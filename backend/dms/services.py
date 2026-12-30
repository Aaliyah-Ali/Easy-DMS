from datetime import date, timedelta
from decimal import Decimal
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import (
    AuditLog,
    Batch,
    Claim,
    CreditNote,
    Dispatch,
    Distributor,
    DistributorDemand,
    DistributorInventory,
    DistributorTransfer,
    DistributorTransferLog,
    Invoice,
    Order,
    OrderItem,
    Payment,
    Product,
    Scheme,
    Warehouse,
)


def push_audit_log(company, user, action: str, details: str):
    AuditLog.objects.create(
        company=company,
        date=timezone.localdate(),
        user=user,
        user_name=user.name if user else 'System',
        role_name=user.role.name if user and user.role_id else 'System',
        action=action,
        details=details,
    )


def calc_line_with_scheme(company_id: int, product: Product, qty: int, order_type: str, today: date | None = None):
    today = today or timezone.localdate()
    rate = Decimal(product.pts if order_type == Order.OrderType.PRIMARY else product.ptr)
    line_sub = rate * qty
    discount = Decimal('0.00')
    free_qty = 0
    scheme_name = ''

    active_schemes = Scheme.objects.filter(
        company_id=company_id,
        status=Scheme.Status.ACTIVE,
        start__lte=today,
        end__gte=today,
        products=product,
    ).order_by('id')

    for scheme in active_schemes:
        rule = scheme.rule_json or {}
        min_qty = int(rule.get('min_qty') or 0)
        if qty < min_qty:
            continue
        if scheme.type == Scheme.SchemeType.PERCENT_DISCOUNT and rule.get('discount_percent'):
            pct = Decimal(str(rule['discount_percent'])) / Decimal('100')
            discount = (line_sub * pct).quantize(Decimal('0.01'))
            scheme_name = scheme.name
            break
        if scheme.type == Scheme.SchemeType.FREE_GOODS and rule.get('buy_qty') and rule.get('free_qty'):
            buy_qty = int(rule['buy_qty'])
            if buy_qty > 0:
                free_qty = (qty // buy_qty) * int(rule['free_qty'])
                scheme_name = scheme.name
                break

    taxable = line_sub - discount
    tax = (taxable * (Decimal(product.tax_rate) / Decimal('100'))).quantize(Decimal('0.01'))
    return {
        'rate': rate,
        'discount': discount,
        'free_qty': free_qty,
        'tax': tax,
        'line_total': taxable + tax,
        'scheme_name': scheme_name,
    }


def _next_company_doc_no(model_cls, company, field_name: str, prefix: str, start_num: int = 1001) -> str:
    count = model_cls.objects.filter(company_id=company.id).count()
    num = start_num + count
    while model_cls.objects.filter(company_id=company.id, **{field_name: f'{prefix}-{num}'}).exists():
        num += 1
    return f'{prefix}-{num}'


def create_order_with_items(company, user, order_type: str, distributor: Distributor, retailer, lines: list[dict], notes: str = '') -> Order:
    if not lines:
        raise ValidationError({'items': 'Add at least one product row.'})
    if distributor.company_id != company.id:
        raise ValidationError({'distributor_id': 'Distributor does not belong to your company.'})
    if order_type == Order.OrderType.SECONDARY:
        if retailer is None:
            raise ValidationError({'retailer_id': 'Retailer is required for secondary orders.'})
        if retailer.distributor.company_id != company.id:
            raise ValidationError({'retailer_id': 'Retailer does not belong to your company.'})
        if retailer.distributor_id != distributor.id:
            raise ValidationError({'retailer_id': 'Retailer does not belong to the selected distributor.'})

    today = timezone.localdate()
    prefix = f'{company.order_prefix or "ORD"}-{order_type}'

    with transaction.atomic():
        order_no = _next_company_doc_no(Order, company, 'order_no', prefix, 1001)
        subtotal = Decimal('0.00')
        discount_total = Decimal('0.00')
        tax_total = Decimal('0.00')
        applied_schemes = []
        prepared_items = []

        for row in lines:
            qty = int(row.get('qty') or 0)
            if qty <= 0:
                raise ValidationError({'items': 'Quantity must be greater than zero.'})
            try:
                product = Product.objects.get(pk=row['product_id'], company_id=company.id, status=Product.Status.ACTIVE)
            except Product.DoesNotExist as exc:
                raise ValidationError({'items': f"Active product {row.get('product_id')} not found in your company."}) from exc

            calc = calc_line_with_scheme(company.id, product, qty, order_type, today)
            subtotal += calc['rate'] * qty
            discount_total += calc['discount']
            tax_total += calc['tax']
            if calc['scheme_name'] and calc['scheme_name'] not in applied_schemes:
                applied_schemes.append(calc['scheme_name'])
            prepared_items.append((product, qty, calc))

        order = Order.objects.create(
            company=company,
            order_no=order_no,
            type=order_type,
            distributor=distributor,
            retailer=retailer if order_type == Order.OrderType.SECONDARY else None,
            created_by_user=user,
            date=today,
            status=Order.Status.SUBMITTED,
            subtotal=subtotal,
            discount_total=discount_total,
            tax_total=tax_total,
            total=subtotal - discount_total + tax_total,
            scheme_applied_name=', '.join(applied_schemes),
            notes=(notes or '').strip(),
        )
        for product, qty, calc in prepared_items:
            OrderItem.objects.create(
                order=order,
                product=product,
                qty=qty,
                free_qty=calc['free_qty'],
                rate=calc['rate'],
                discount=calc['discount'],
                tax=calc['tax'],
            )

        push_audit_log(
            company,
            user,
            f'Order Created ({order_no})',
            f'{order.get_type_display()} order total {order.total}',
        )
        return order


def receive_primary_order_grn(order: Order, user) -> Order:
    if order.type != Order.OrderType.PRIMARY:
        raise ValidationError('GRN is only valid for Primary orders.')
    if order.status != Order.Status.DISPATCHED:
        raise ValidationError('Only Dispatched primary orders can be received via GRN.')

    today = timezone.localdate()
    default_expiry = date(today.year + 1, today.month, min(today.day, 28))

    with transaction.atomic():
        order = Order.objects.select_for_update().get(pk=order.pk)
        if order.status != Order.Status.DISPATCHED:
            raise ValidationError('Order status already changed.')

        warehouse = Warehouse.objects.filter(distributor_id=order.distributor_id).order_by('id').first()
        if warehouse is None:
            warehouse = Warehouse.objects.create(
                distributor=order.distributor,
                name=f'{order.distributor.name[:100]} Main Godown',
                location=order.distributor.territory.name,
            )

        for item in order.items.select_related('product').all():
            total_qty = item.qty + item.free_qty
            batch_no = f'GRN-{order.order_no}-{item.product.sku}'
            batch, created = Batch.objects.select_for_update().get_or_create(
                warehouse=warehouse,
                product=item.product,
                batch_no=batch_no,
                defaults={'expiry': default_expiry, 'qty': total_qty},
            )
            if not created:
                batch.qty = F('qty') + total_qty
                batch.save(update_fields=['qty'])

            dist_batch_no = f'{batch_no}-D{order.distributor_id}'
            inv, inv_created = DistributorInventory.objects.select_for_update().get_or_create(
                distributor=order.distributor,
                product=item.product,
                distributor_batch_no=dist_batch_no,
                defaults={
                    'source_warehouse': warehouse,
                    'original_batch_no': batch_no,
                    'warehouse_batch_no': batch_no,
                    'quantity_received': total_qty,
                    'available_quantity': total_qty,
                    'expiry_date': default_expiry,
                    'stock_status': DistributorInventory.StockStatus.AVAILABLE,
                },
            )
            if not inv_created:
                inv.quantity_received += total_qty
                inv.available_quantity += total_qty
                inv.stock_status = DistributorInventory.StockStatus.AVAILABLE
                inv.save(update_fields=['quantity_received', 'available_quantity', 'stock_status', 'updated_date'])

        order.status = Order.Status.RECEIVED
        order.save(update_fields=['status'])

        due_date = today + timedelta(days=order.company.default_credit_days)
        invoice_no = _next_company_doc_no(Invoice, order.company, 'invoice_no', f'{order.company.invoice_prefix or "INV"}-P', 2001)
        Invoice.objects.create(
            company=order.company,
            order=order,
            order_type=Order.OrderType.PRIMARY,
            distributor=order.distributor,
            retailer=None,
            party_name=order.distributor.name,
            invoice_no=invoice_no,
            date=today,
            due_date=due_date,
            subtotal=order.subtotal,
            discount_total=order.discount_total,
            tax_total=order.tax_total,
            total=order.total,
            paid_amount=Decimal('0.00'),
            status=Invoice.Status.UNPAID,
        )

        push_audit_log(
            order.company,
            user,
            f'GRN Received ({order.order_no})',
            f'Added stock to {warehouse.name} and generated invoice {invoice_no}',
        )
        return order


def bill_and_dispatch_secondary_order(order: Order, user, driver=None, vehicle: str = '') -> tuple[Order, Invoice, Dispatch]:
    if order.type != Order.OrderType.SECONDARY:
        raise ValidationError('Billing & dispatch is only valid for Secondary orders.')
    if order.status not in (Order.Status.SUBMITTED, Order.Status.APPROVED):
        raise ValidationError('Order must be Submitted or Approved before billing.')
    if driver is not None and driver.company_id != order.company_id:
        raise ValidationError({'driver_id': 'Selected delivery driver does not belong to your company.'})

    today = timezone.localdate()

    with transaction.atomic():
        order = Order.objects.select_for_update().select_related('company', 'distributor', 'retailer').get(pk=order.pk)
        if order.status not in (Order.Status.SUBMITTED, Order.Status.APPROVED):
            raise ValidationError('Order status already changed.')

        warehouse_ids = list(
            Warehouse.objects.filter(distributor_id=order.distributor_id).values_list('id', flat=True)
        )

        for item in order.items.select_related('product').all():
            need = item.qty + item.free_qty
            batches = list(
                Batch.objects.select_for_update()
                .filter(warehouse_id__in=warehouse_ids, product_id=item.product_id, qty__gt=0)
                .order_by('expiry', 'id')
            )
            available = sum(b.qty for b in batches)
            if available < need:
                raise ValidationError(
                    f'Insufficient stock for {item.product.name} ({item.product.sku}): available {available}, required {need}.'
                )

            remaining = need
            for b in batches:
                if remaining <= 0:
                    break
                take = min(b.qty, remaining)
                b.qty -= take
                remaining -= take
                b.save(update_fields=['qty'])

            # Keep transfer inventory aligned if matching distributor inventory exists
            inv_rows = list(
                DistributorInventory.objects.select_for_update()
                .filter(distributor_id=order.distributor_id, product_id=item.product_id, available_quantity__gt=0)
                .order_by('expiry_date', 'id')
            )
            inv_rem = need
            for inv in inv_rows:
                if inv_rem <= 0:
                    break
                take = min(inv.available_quantity, inv_rem)
                inv.available_quantity -= take
                inv.quantity_sold += take
                inv.stock_status = (
                    DistributorInventory.StockStatus.OUT_OF_STOCK
                    if inv.available_quantity == 0
                    else DistributorInventory.StockStatus.AVAILABLE
                )
                inv_rem -= take
                inv.save(update_fields=['available_quantity', 'quantity_sold', 'stock_status', 'updated_date'])

        due_date = today + timedelta(days=order.company.default_credit_days)
        invoice_no = _next_company_doc_no(Invoice, order.company, 'invoice_no', f'{order.company.invoice_prefix or "INV"}-S', 3001)
        invoice = Invoice.objects.create(
            company=order.company,
            order=order,
            order_type=Order.OrderType.SECONDARY,
            distributor=order.distributor,
            retailer=order.retailer,
            party_name=order.retailer.name if order.retailer else order.distributor.name,
            invoice_no=invoice_no,
            date=today,
            due_date=due_date,
            subtotal=order.subtotal,
            discount_total=order.discount_total,
            tax_total=order.tax_total,
            total=order.total,
            paid_amount=Decimal('0.00'),
            status=Invoice.Status.UNPAID,
        )

        dispatch = Dispatch.objects.create(
            order=order,
            invoice=invoice,
            retailer_name=order.retailer.name if order.retailer else '',
            address=order.retailer.address if order.retailer else order.distributor.address,
            phone=order.retailer.phone if order.retailer else order.distributor.phone,
            driver=driver,
            vehicle=(vehicle or 'Assigned Van').strip(),
            status=Dispatch.Status.READY,
        )

        order.status = Order.Status.DISPATCHED
        order.save(update_fields=['status'])

        push_audit_log(
            order.company,
            user,
            f'Order Billed & Dispatched ({order.order_no})',
            f'Generated invoice {invoice_no} and dispatch #{dispatch.id}',
        )
        return order, invoice, dispatch


def record_invoice_payment(invoice: Invoice, user, mode: str, amount: Decimal, ref_no: str, pay_date: date | None = None) -> Payment:
    if amount <= 0:
        raise ValidationError({'amount': 'Payment amount must be greater than zero.'})

    with transaction.atomic():
        invoice = Invoice.objects.select_for_update().select_related('company').get(pk=invoice.pk)
        pending = invoice.total - invoice.paid_amount
        if amount > pending:
            raise ValidationError({'amount': f'Amount exceeds remaining balance ({pending}).'})

        payment = Payment.objects.create(
            invoice=invoice,
            mode=mode,
            amount=amount,
            date=pay_date or timezone.localdate(),
            ref_no=(ref_no or '').strip() or f'REF-{invoice.id}',
            recorded_by_user=user,
        )
        invoice.paid_amount += amount
        invoice.status = Invoice.Status.PAID if invoice.paid_amount >= invoice.total else Invoice.Status.PARTIAL
        invoice.save(update_fields=['paid_amount', 'status'])

        push_audit_log(
            invoice.company,
            user,
            f'Payment Recorded ({invoice.invoice_no})',
            f'Received {amount} via {mode}',
        )
        return payment


def resolve_claim_decision(claim: Claim, user, decision: str) -> tuple[Claim, CreditNote | None]:
    if claim.status != Claim.Status.PENDING:
        raise ValidationError('Only Pending claims can be resolved.')
    if decision not in (Claim.Status.APPROVED, Claim.Status.REJECTED):
        raise ValidationError({'status': 'Decision must be Approved or Rejected.'})

    with transaction.atomic():
        claim = Claim.objects.select_for_update().select_related('distributor__company').get(pk=claim.pk)
        if claim.status != Claim.Status.PENDING:
            raise ValidationError('Claim already resolved.')

        claim.status = decision
        claim.save(update_fields=['status'])

        credit_note = None
        company = claim.distributor.company
        if decision == Claim.Status.APPROVED:
            note_no = _next_company_doc_no(CreditNote, company, 'note_no', 'CN', 501)
            credit_note = CreditNote.objects.create(
                company=company,
                note_no=note_no,
                invoice=None,
                claim=claim,
                distributor=claim.distributor,
                party_name=claim.distributor.name,
                amount=claim.amount,
                date=timezone.localdate(),
                reason=f'{claim.type} claim approved: {claim.reason}',
            )
            push_audit_log(
                company,
                user,
                f'Claim Approved ({note_no})',
                f'Approved {claim.type} claim for {claim.amount}',
            )
        else:
            push_audit_log(company, user, f'Claim Rejected (#{claim.id})', f'Rejected {claim.type} claim')

        return claim, credit_note


# ─── Distributor-to-Distributor Transfer Services (Distributor_DOC.docx) ──────

def validate_transfer_eligibility(from_dist: Distributor, to_dist: Distributor, source_inv: DistributorInventory):
    if from_dist.company_id != to_dist.company_id:
        raise ValidationError('Cross-company stock transfers are forbidden.')
    if from_dist.id == to_dist.id:
        raise ValidationError('Source and destination distributors must be different.')
    if from_dist.status != Distributor.Status.ACTIVE or to_dist.status != Distributor.Status.ACTIVE:
        raise ValidationError('Both distributors must be Active for transfers.')
    if source_inv.distributor_id != from_dist.id:
        raise ValidationError('Source inventory record does not belong to the source distributor.')
    if source_inv.available_quantity <= 0:
        raise ValidationError('Source batch has zero available quantity.')

    src_ter = from_dist.territory
    dst_ter = to_dist.territory
    if src_ter.region.strip().lower() != dst_ter.region.strip().lower():
        raise ValidationError('Transfer denied: source and destination must be in the same Region.')
    src_city = (src_ter.city or '').strip().lower()
    dst_city = (dst_ter.city or '').strip().lower()
    if not src_city or not dst_city:
        raise ValidationError('Transfer denied: both territories must have an explicit City configured.')
    if src_city != dst_city:
        raise ValidationError('Transfer denied: source and destination must be in the same City.')


def create_transfer_request(to_dist: Distributor, source_inv: DistributorInventory, requested_qty: int, user, demand: DistributorDemand | None = None, remarks: str = '') -> DistributorTransfer:
    if requested_qty <= 0:
        raise ValidationError({'requested_quantity': 'Requested quantity must be positive.'})

    with transaction.atomic():
        source_inv = DistributorInventory.objects.select_for_update().select_related(
            'distributor__territory', 'product'
        ).get(pk=source_inv.pk)
        to_dist = Distributor.objects.select_related('territory').get(pk=to_dist.pk)
        from_dist = source_inv.distributor

        validate_transfer_eligibility(from_dist, to_dist, source_inv)

        if demand is not None:
            if demand.distributor_id != to_dist.id or demand.product_id != source_inv.product_id:
                raise ValidationError({'demand_id': 'Demand does not match requesting distributor and product.'})
            effective_req = min(requested_qty, demand.remaining_quantity)
            if effective_req <= 0:
                raise ValidationError({'demand_id': 'Demand already has zero remaining quantity.'})
        else:
            effective_req = requested_qty

        transfer_qty = min(effective_req, source_inv.available_quantity)
        remaining_demand = max(effective_req - transfer_qty, 0)

        transfer = DistributorTransfer.objects.create(
            from_distributor=from_dist,
            to_distributor=to_dist,
            demand=demand,
            product=source_inv.product,
            source_inventory=source_inv,
            original_batch_no=source_inv.original_batch_no,
            source_distributor_batch=source_inv.distributor_batch_no,
            requested_quantity=effective_req,
            available_quantity=source_inv.available_quantity,
            transfer_quantity=transfer_qty,
            remaining_demand=remaining_demand,
            transfer_status=DistributorTransfer.Status.REQUESTED,
            requested_by=user,
            remarks=(remarks or '').strip(),
        )

        DistributorTransferLog.objects.create(
            transfer=transfer,
            action='REQUESTED',
            from_distributor=from_dist,
            to_distributor=to_dist,
            product=source_inv.product,
            batch_no=source_inv.distributor_batch_no,
            quantity=transfer_qty,
            previous_source_quantity=source_inv.available_quantity,
            new_source_quantity=source_inv.available_quantity,
            previous_destination_quantity=0,
            new_destination_quantity=0,
            action_by=user,
            remarks=transfer.remarks or 'Transfer requested',
        )
        push_audit_log(
            from_dist.company,
            user,
            f'Transfer Requested (#{transfer.id})',
            f'{to_dist.code} requested {transfer_qty} of {source_inv.product.sku} from {from_dist.code}',
        )
        return transfer


def approve_transfer_request(transfer: DistributorTransfer, user) -> DistributorTransfer:
    with transaction.atomic():
        transfer = DistributorTransfer.objects.select_for_update().select_related(
            'from_distributor__territory', 'to_distributor__territory', 'source_inventory', 'product'
        ).get(pk=transfer.pk)
        if transfer.transfer_status != DistributorTransfer.Status.REQUESTED:
            raise ValidationError('Only REQUESTED transfers can be approved.')

        validate_transfer_eligibility(transfer.from_distributor, transfer.to_distributor, transfer.source_inventory)
        if transfer.source_inventory.available_quantity < transfer.transfer_quantity:
            raise ValidationError('Source inventory no longer has enough available quantity.')

        transfer.transfer_status = DistributorTransfer.Status.APPROVED
        transfer.approved_by = user
        transfer.approved_date = timezone.now()
        transfer.save(update_fields=['transfer_status', 'approved_by', 'approved_date'])

        DistributorTransferLog.objects.create(
            transfer=transfer,
            action='APPROVED',
            from_distributor=transfer.from_distributor,
            to_distributor=transfer.to_distributor,
            product=transfer.product,
            batch_no=transfer.source_distributor_batch,
            quantity=transfer.transfer_quantity,
            previous_source_quantity=transfer.source_inventory.available_quantity,
            new_source_quantity=transfer.source_inventory.available_quantity,
            previous_destination_quantity=0,
            new_destination_quantity=0,
            action_by=user,
            remarks='Transfer approved',
        )
        return transfer


def complete_transfer_request(transfer: DistributorTransfer, user) -> DistributorTransfer:
    with transaction.atomic():
        transfer = DistributorTransfer.objects.select_for_update().select_related(
            'from_distributor__territory',
            'to_distributor__territory',
            'source_inventory',
            'product',
            'demand',
        ).get(pk=transfer.pk)
        if transfer.transfer_status != DistributorTransfer.Status.APPROVED:
            raise ValidationError('Transfer must be APPROVED before completion.')

        source_inv = DistributorInventory.objects.select_for_update().get(pk=transfer.source_inventory_id)
        validate_transfer_eligibility(transfer.from_distributor, transfer.to_distributor, source_inv)

        qty = transfer.transfer_quantity
        if source_inv.available_quantity < qty:
            raise ValidationError(
                f'Insufficient source available quantity ({source_inv.available_quantity} < {qty}).'
            )

        prev_src = source_inv.available_quantity
        source_inv.available_quantity -= qty
        source_inv.quantity_transferred_out += qty
        source_inv.stock_status = (
            DistributorInventory.StockStatus.OUT_OF_STOCK
            if source_inv.available_quantity == 0
            else DistributorInventory.StockStatus.AVAILABLE
        )
        source_inv.save(update_fields=['available_quantity', 'quantity_transferred_out', 'stock_status', 'updated_date'])

        # Lineage batch ID: B26000005-D4 -> B26000005-D4-D2
        dest_batch_no = f'{source_inv.distributor_batch_no}-D{transfer.to_distributor_id}'
        dest_inv, created = DistributorInventory.objects.select_for_update().get_or_create(
            distributor=transfer.to_distributor,
            product=transfer.product,
            distributor_batch_no=dest_batch_no,
            defaults={
                'source_warehouse': source_inv.source_warehouse,
                'original_batch_no': source_inv.original_batch_no,
                'warehouse_batch_no': source_inv.warehouse_batch_no,
                'source_distributor_batch_no': source_inv.distributor_batch_no,
                'quantity_transferred_in': qty,
                'available_quantity': qty,
                'expiry_date': source_inv.expiry_date,
                'stock_status': DistributorInventory.StockStatus.AVAILABLE,
            },
        )
        prev_dest = 0 if created else dest_inv.available_quantity
        if not created:
            dest_inv.quantity_transferred_in += qty
            dest_inv.available_quantity += qty
            dest_inv.stock_status = DistributorInventory.StockStatus.AVAILABLE
            dest_inv.save(update_fields=['quantity_transferred_in', 'available_quantity', 'stock_status', 'updated_date'])

        # Also sync a destination Warehouse Batch so downstream Secondary Orders can consume it via FEFO!
        dest_wh = Warehouse.objects.filter(distributor_id=transfer.to_distributor_id).order_by('id').first()
        if dest_wh is None:
            dest_wh = Warehouse.objects.create(
                distributor=transfer.to_distributor,
                name=f'{transfer.to_distributor.name[:100]} Main Godown',
                location=transfer.to_distributor.territory.name,
            )
        dest_wh_batch, b_created = Batch.objects.select_for_update().get_or_create(
            warehouse=dest_wh,
            product=transfer.product,
            batch_no=dest_batch_no,
            defaults={'expiry': source_inv.expiry_date, 'qty': qty},
        )
        if not b_created:
            dest_wh_batch.qty += qty
            dest_wh_batch.save(update_fields=['qty'])

        # Deduct matching quantity from source warehouse batch if present
        src_batches = list(
            Batch.objects.select_for_update()
            .filter(warehouse__distributor_id=transfer.from_distributor_id, product_id=transfer.product_id, qty__gt=0)
            .order_by('expiry', 'id')
        )
        src_rem = qty
        for b in src_batches:
            if src_rem <= 0:
                break
            take = min(b.qty, src_rem)
            b.qty -= take
            src_rem -= take
            b.save(update_fields=['qty'])

        if transfer.demand_id:
            demand = DistributorDemand.objects.select_for_update().get(pk=transfer.demand_id)
            demand.fulfilled_quantity = min(demand.required_quantity, demand.fulfilled_quantity + qty)
            demand.remaining_quantity = max(demand.required_quantity - demand.fulfilled_quantity, 0)
            demand.demand_status = (
                DistributorDemand.Status.FULFILLED
                if demand.remaining_quantity == 0
                else DistributorDemand.Status.PARTIALLY_FULFILLED
            )
            demand.updated_by = user
            demand.save(update_fields=['fulfilled_quantity', 'remaining_quantity', 'demand_status', 'updated_by'])

        transfer.destination_inventory = dest_inv
        transfer.destination_distributor_batch = dest_batch_no
        transfer.transfer_status = DistributorTransfer.Status.COMPLETED
        transfer.completed_by = user
        transfer.completed_date = timezone.now()
        transfer.save(
            update_fields=[
                'destination_inventory',
                'destination_distributor_batch',
                'transfer_status',
                'completed_by',
                'completed_date',
            ]
        )

        DistributorTransferLog.objects.create(
            transfer=transfer,
            action='COMPLETED',
            from_distributor=transfer.from_distributor,
            to_distributor=transfer.to_distributor,
            product=transfer.product,
            batch_no=dest_batch_no,
            quantity=qty,
            previous_source_quantity=prev_src,
            new_source_quantity=source_inv.available_quantity,
            previous_destination_quantity=prev_dest,
            new_destination_quantity=dest_inv.available_quantity,
            action_by=user,
            remarks='Transfer completed atomically with batch lineage',
        )
        push_audit_log(
            transfer.from_distributor.company,
            user,
            f'Transfer Completed (#{transfer.id})',
            f'Transferred {qty} of {transfer.product.sku} from {transfer.from_distributor.code} to {transfer.to_distributor.code}',
        )
        return transfer
