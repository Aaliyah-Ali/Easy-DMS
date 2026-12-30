from datetime import timedelta
from decimal import Decimal
from django.db import transaction
from django.db.models import F, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Role, User
from accounts.permissions import HasDmsRolePermission, IsActiveDmsUser, role_has_permission
from accounts.serializers import CompanySerializer, RoleSummarySerializer, UserSummarySerializer
from .models import (
    AuditLog,
    Batch,
    Beat,
    Category,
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
    Payment,
    Product,
    Retailer,
    Scheme,
    Territory,
    Warehouse,
)
from .serializers import (
    AuditLogSerializer,
    BatchSerializer,
    BeatSerializer,
    CategorySerializer,
    ClaimSerializer,
    CreditNoteSerializer,
    DispatchSerializer,
    DistributorDemandSerializer,
    DistributorInventorySerializer,
    DistributorSerializer,
    DistributorTransferLogSerializer,
    DistributorTransferSerializer,
    InvoiceSerializer,
    OrderSerializer,
    PaymentSerializer,
    ProductSerializer,
    RetailerSerializer,
    SchemeSerializer,
    TerritorySerializer,
    WarehouseSerializer,
)
from .services import (
    approve_transfer_request,
    bill_and_dispatch_secondary_order,
    complete_transfer_request,
    create_order_with_items,
    create_transfer_request,
    push_audit_log,
    receive_primary_order_grn,
    record_invoice_payment,
    resolve_claim_decision,
)


def _parse_positive_int(raw_value, field_name: str) -> int:
    if isinstance(raw_value, bool) or raw_value is None:
        raise ValidationError({field_name: f'Enter a valid positive integer for {field_name}.'})
    text = str(raw_value).strip()
    if not text or not text.isdigit():
        raise ValidationError({field_name: f'Enter a valid positive integer for {field_name}.'})
    parsed = int(text)
    if parsed <= 0:
        raise ValidationError({field_name: f'Enter a valid positive integer for {field_name}.'})
    return parsed


def _resolve_distributor_for_user(user: User, explicit_dist_id=None) -> Distributor:
    role_name = user.role.name if user.role_id else ''
    has_explicit = explicit_dist_id is not None and str(explicit_dist_id).strip() != ''
    dist_pk = _parse_positive_int(explicit_dist_id, 'distributor_id') if has_explicit else None

    if role_name == 'Distributor':
        if user.linked_distributor_id:
            dist = get_object_or_404(Distributor, pk=user.linked_distributor_id, company_id=user.company_id)
            if dist_pk is not None and dist_pk != dist.id:
                raise PermissionDenied('You can only act for your own linked distributor.')
            return dist
        raise ValidationError('Your Distributor account is not linked to a Distributor record yet.')

    if dist_pk is None:
        if user.linked_distributor_id:
            return get_object_or_404(Distributor, pk=user.linked_distributor_id, company_id=user.company_id)
        dist = Distributor.objects.filter(company_id=user.company_id, status=Distributor.Status.ACTIVE).order_by('id').first()
        if dist is None:
            raise ValidationError('No active distributor found in your company.')
        return dist
    return get_object_or_404(Distributor, pk=dist_pk, company_id=user.company_id)


def _resolve_retailer_for_user(user: User, explicit_ret_id=None) -> Retailer:
    role_name = user.role.name if user.role_id else ''
    has_explicit = explicit_ret_id is not None and str(explicit_ret_id).strip() != ''
    ret_pk = _parse_positive_int(explicit_ret_id, 'retailer_id') if has_explicit else None

    if role_name == 'Retailer':
        if not user.linked_retailer_id:
            raise ValidationError('Your Retailer account is not linked to a Retailer shop record yet.')
        ret = get_object_or_404(Retailer, pk=user.linked_retailer_id, distributor__company_id=user.company_id)
        if ret_pk is not None and ret_pk != ret.id:
            raise PermissionDenied('You can only place orders for your own shop.')
        return ret
    if ret_pk is None:
        raise ValidationError({'retailer_id': 'Retailer is required.'})
    return get_object_or_404(Retailer, pk=ret_pk, distributor__company_id=user.company_id)


def _scoped_orders_qs(user: User):
    role = getattr(user, 'role', None)
    role_name = role.name if role else ''
    qs = (
        Order.objects.filter(company_id=user.company_id)
        .select_related('distributor', 'retailer', 'created_by_user')
        .prefetch_related('items__product')
    )
    if role_name == 'Company Manager':
        return qs.filter(type=Order.OrderType.PRIMARY)
    if role_name == 'Distributor':
        return qs.filter(distributor_id=user.linked_distributor_id) if user.linked_distributor_id else qs.none()
    if role_name == 'Retailer':
        return qs.filter(retailer_id=user.linked_retailer_id, type=Order.OrderType.SECONDARY) if user.linked_retailer_id else qs.none()
    if role_name == 'Salesman':
        if not user.linked_distributor_id:
            return qs.none()
        return qs.filter(distributor_id=user.linked_distributor_id, type=Order.OrderType.SECONDARY)
    if role_has_permission(role, 'orders:primary_approve') or role_has_permission(role, 'orders:secondary_manage'):
        return qs
    return qs.none()


def _scoped_invoices_qs(user: User):
    role = getattr(user, 'role', None)
    role_name = role.name if role else ''
    if not (
        role_has_permission(role, 'invoices:view')
        or role_has_permission(role, 'payments:record')
        or role_has_permission(role, 'reports:view')
    ):
        return Invoice.objects.none()

    qs = Invoice.objects.filter(company_id=user.company_id).select_related('distributor', 'retailer', 'order')
    if role_name == 'Distributor':
        return qs.filter(distributor_id=user.linked_distributor_id) if user.linked_distributor_id else qs.none()
    if role_name == 'Retailer':
        return qs.filter(retailer_id=user.linked_retailer_id, order_type=Order.OrderType.SECONDARY) if user.linked_retailer_id else qs.none()
    if role_name == 'Salesman':
        if not user.linked_distributor_id:
            return qs.none()
        return qs.filter(distributor_id=user.linked_distributor_id, order_type=Order.OrderType.SECONDARY)
    return qs


class DmsBootstrapView(APIView):
    """
    Return company-isolated, strictly role-and-entity-scoped state for the authenticated user.
    Never exposes users, invoices, payments, claims, stock, or customers unrelated to the caller's role.
    """

    permission_classes = (IsAuthenticated, IsActiveDmsUser)

    def get(self, request):
        user = request.user
        cid = user.company_id
        role = user.role
        role_name = role.name if role else ''

        can_users = role_has_permission(role, 'users:manage')
        can_dist_view = role_has_permission(role, 'distributors:view') or role_has_permission(role, 'distributors:approve')
        can_reports = role_has_permission(role, 'reports:view')
        can_products = (
            role_has_permission(role, 'products:view')
            or role_has_permission(role, 'products:manage')
            or role_has_permission(role, 'orders:primary_create')
            or role_has_permission(role, 'orders:secondary_create')
            or role_has_permission(role, 'orders:primary_approve')
            or role_has_permission(role, 'orders:secondary_manage')
            or role_has_permission(role, 'stock:view')
            or role_has_permission(role, 'schemes:view')
            or can_reports
        )
        can_retailers = (
            role_has_permission(role, 'retailers:view')
            or role_has_permission(role, 'retailers:manage')
            or role_has_permission(role, 'orders:secondary_create')
            or role_has_permission(role, 'orders:secondary_manage')
        )
        can_stock = role_has_permission(role, 'stock:view') or role_has_permission(role, 'stock:manage')
        can_stock_summary = can_stock or (can_reports and role_name in ('Super Admin', 'Company Manager'))
        can_schemes = (
            role_has_permission(role, 'schemes:view')
            or role_has_permission(role, 'schemes:manage')
            or role_has_permission(role, 'orders:primary_create')
            or role_has_permission(role, 'orders:secondary_create')
        )
        can_invoices = role_has_permission(role, 'invoices:view') or role_has_permission(role, 'payments:record') or can_reports
        can_payments = role_has_permission(role, 'payments:record') or role_has_permission(role, 'invoices:view') or can_reports
        can_claims = role_has_permission(role, 'claims:create') or role_has_permission(role, 'claims:approve')
        can_credit_notes = role_has_permission(role, 'credit_notes:view') or role_has_permission(role, 'claims:approve')
        can_dispatches = role_has_permission(role, 'dispatches:view') or role_has_permission(role, 'dispatches:update')

        if can_users:
            users_qs = User.objects.filter(company_id=cid).select_related(
                'role', 'company', 'linked_distributor', 'linked_retailer'
            ).order_by('id')
        elif role_name == 'Distributor' and user.linked_distributor_id:
            users_qs = (
                User.objects.filter(company_id=cid)
                .filter(Q(pk=user.pk) | Q(role__name='Salesman', linked_distributor_id=user.linked_distributor_id))
                .select_related('role', 'company', 'linked_distributor', 'linked_retailer')
                .order_by('id')
            )
        else:
            users_qs = User.objects.filter(pk=user.pk).select_related(
                'role', 'company', 'linked_distributor', 'linked_retailer'
            )

        roles_qs = (
            Role.objects.all().order_by('id')
            if (can_users or role_has_permission(role, 'roles:view'))
            else Role.objects.filter(pk=role.id) if role else Role.objects.none()
        )

        if can_dist_view or can_reports:
            territories = Territory.objects.filter(company_id=cid).order_by('id')
            distributors = Distributor.objects.filter(company_id=cid).select_related('territory').order_by('id')
        elif role_name in ('Distributor', 'Salesman') and user.linked_distributor_id:
            distributors = Distributor.objects.filter(pk=user.linked_distributor_id, company_id=cid).select_related('territory')
            territories = Territory.objects.filter(company_id=cid, distributors__id=user.linked_distributor_id).distinct()
        else:
            territories = Territory.objects.none()
            distributors = Distributor.objects.none()

        if can_retailers:
            beats_qs = Beat.objects.filter(company_id=cid).select_related('salesman').order_by('id')
            retailers_qs = Retailer.objects.filter(distributor__company_id=cid).select_related('distributor', 'beat').order_by('id')
            if role_name == 'Distributor':
                if user.linked_distributor_id:
                    retailers_qs = retailers_qs.filter(distributor_id=user.linked_distributor_id)
                    beats_qs = beats_qs.filter(
                        Q(salesman__linked_distributor_id=user.linked_distributor_id)
                        | Q(retailers__distributor_id=user.linked_distributor_id)
                    ).distinct()
                else:
                    retailers_qs = retailers_qs.none()
                    beats_qs = beats_qs.none()
            elif role_name == 'Salesman':
                if user.linked_distributor_id:
                    retailers_qs = retailers_qs.filter(distributor_id=user.linked_distributor_id)
                    beats_qs = beats_qs.filter(
                        Q(salesman_id=user.id) | Q(salesman__linked_distributor_id=user.linked_distributor_id)
                    ).distinct()
                else:
                    retailers_qs = retailers_qs.none()
                    beats_qs = beats_qs.filter(salesman_id=user.id)
            elif role_name == 'Retailer':
                if user.linked_retailer_id:
                    retailers_qs = retailers_qs.filter(pk=user.linked_retailer_id)
                    beats_qs = beats_qs.filter(retailers__id=user.linked_retailer_id).distinct()
                else:
                    retailers_qs = retailers_qs.none()
                    beats_qs = beats_qs.none()
        else:
            beats_qs = Beat.objects.none()
            retailers_qs = Retailer.objects.none()

        categories = Category.objects.filter(company_id=cid).order_by('id') if can_products else Category.objects.none()
        products = Product.objects.filter(company_id=cid).select_related('category').order_by('id') if can_products else Product.objects.none()

        if can_stock_summary:
            warehouses_qs = Warehouse.objects.filter(distributor__company_id=cid).select_related('distributor').order_by('id')
            batches_qs = Batch.objects.filter(warehouse__distributor__company_id=cid).select_related('product', 'warehouse__distributor').order_by('expiry', 'id')
            if role_name == 'Distributor':
                if user.linked_distributor_id:
                    warehouses_qs = warehouses_qs.filter(distributor_id=user.linked_distributor_id)
                    batches_qs = batches_qs.filter(warehouse__distributor_id=user.linked_distributor_id)
                else:
                    warehouses_qs = warehouses_qs.none()
                    batches_qs = batches_qs.none()
        else:
            warehouses_qs = Warehouse.objects.none()
            batches_qs = Batch.objects.none()

        schemes = Scheme.objects.filter(company_id=cid).prefetch_related('products').order_by('-id') if can_schemes else Scheme.objects.none()
        orders = _scoped_orders_qs(user).order_by('-id')
        invoices = _scoped_invoices_qs(user).order_by('-id') if can_invoices else Invoice.objects.none()
        payments = (
            Payment.objects.filter(invoice__in=invoices).select_related('invoice', 'recorded_by_user').order_by('-id')
            if can_payments
            else Payment.objects.none()
        )

        if can_claims:
            claims_qs = Claim.objects.filter(distributor__company_id=cid).select_related('distributor').order_by('-id')
            if role_name == 'Distributor':
                claims_qs = claims_qs.filter(distributor_id=user.linked_distributor_id) if user.linked_distributor_id else claims_qs.none()
        else:
            claims_qs = Claim.objects.none()

        if can_credit_notes:
            credit_notes_qs = CreditNote.objects.filter(company_id=cid).order_by('-id')
            if role_name == 'Distributor':
                credit_notes_qs = credit_notes_qs.filter(distributor_id=user.linked_distributor_id) if user.linked_distributor_id else credit_notes_qs.none()
        else:
            credit_notes_qs = CreditNote.objects.none()

        if can_dispatches:
            dispatches_qs = (
                Dispatch.objects.filter(order__company_id=cid)
                .select_related('order', 'invoice', 'driver')
                .prefetch_related('order__items__product')
                .order_by('-id')
            )
            if role_name == 'Distributor':
                dispatches_qs = dispatches_qs.filter(order__distributor_id=user.linked_distributor_id) if user.linked_distributor_id else dispatches_qs.none()
            elif role_name == 'Delivery Staff':
                dispatches_qs = dispatches_qs.filter(Q(driver_id=user.id) | Q(driver__isnull=True))
        else:
            dispatches_qs = Dispatch.objects.none()

        audit_logs_qs = (
            AuditLog.objects.filter(company_id=cid).order_by('-id')[:100]
            if (can_reports or role_has_permission(role, 'settings:manage'))
            else AuditLog.objects.none()
        )

        if can_stock:
            inv_qs = DistributorInventory.objects.filter(distributor__company_id=cid).select_related(
                'distributor__territory', 'product'
            )
            demands_qs = DistributorDemand.objects.filter(distributor__company_id=cid).select_related(
                'distributor__territory', 'product'
            )
            transfers_qs = DistributorTransfer.objects.filter(from_distributor__company_id=cid).select_related(
                'from_distributor', 'to_distributor', 'product'
            )
            transfer_logs_qs = DistributorTransferLog.objects.filter(from_distributor__company_id=cid).select_related(
                'from_distributor', 'to_distributor', 'product', 'action_by'
            )
            if role_name == 'Distributor':
                if user.linked_distributor_id:
                    did = user.linked_distributor_id
                    inv_qs = inv_qs.filter(distributor_id=did)
                    demands_qs = demands_qs.filter(distributor_id=did)
                    transfers_qs = transfers_qs.filter(Q(from_distributor_id=did) | Q(to_distributor_id=did))
                    transfer_logs_qs = transfer_logs_qs.filter(Q(from_distributor_id=did) | Q(to_distributor_id=did))
                else:
                    inv_qs = inv_qs.none()
                    demands_qs = demands_qs.none()
                    transfers_qs = transfers_qs.none()
                    transfer_logs_qs = transfer_logs_qs.none()
        else:
            inv_qs = DistributorInventory.objects.none()
            demands_qs = DistributorDemand.objects.none()
            transfers_qs = DistributorTransfer.objects.none()
            transfer_logs_qs = DistributorTransferLog.objects.none()

        return Response(
            {
                'company': CompanySerializer(user.company).data,
                'roles': RoleSummarySerializer(roles_qs, many=True).data,
                'users': UserSummarySerializer(users_qs, many=True).data,
                'territories': TerritorySerializer(territories, many=True).data,
                'distributors': DistributorSerializer(distributors, many=True).data,
                'beats': BeatSerializer(beats_qs, many=True).data,
                'retailers': RetailerSerializer(retailers_qs, many=True).data,
                'categories': CategorySerializer(categories, many=True).data,
                'products': ProductSerializer(products, many=True).data,
                'warehouses': WarehouseSerializer(warehouses_qs, many=True).data,
                'batches': BatchSerializer(batches_qs, many=True).data,
                'schemes': SchemeSerializer(schemes, many=True).data,
                'orders': OrderSerializer(orders, many=True).data,
                'invoices': InvoiceSerializer(invoices, many=True).data,
                'payments': PaymentSerializer(payments, many=True).data,
                'claims': ClaimSerializer(claims_qs, many=True).data,
                'credit_notes': CreditNoteSerializer(credit_notes_qs, many=True).data,
                'dispatches': DispatchSerializer(dispatches_qs, many=True).data,
                'audit_logs': AuditLogSerializer(audit_logs_qs, many=True).data,
                'distributor_inventory': DistributorInventorySerializer(inv_qs, many=True).data,
                'distributor_demands': DistributorDemandSerializer(demands_qs, many=True).data,
                'distributor_transfers': DistributorTransferSerializer(transfers_qs, many=True).data,
                'distributor_transfer_logs': DistributorTransferLogSerializer(transfer_logs_qs, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class TerritoryListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('distributors:view', 'distributors:approve', 'settings:manage', 'stock:view'),
        'POST': ('settings:manage', 'distributors:approve'),
    }

    def get(self, request):
        user = request.user
        role = user.role
        qs = Territory.objects.filter(company_id=user.company_id).order_by('id')
        if (
            user.role.name == 'Distributor'
            and not (role_has_permission(role, 'distributors:view') or role_has_permission(role, 'reports:view'))
        ):
            qs = qs.filter(distributors__id=user.linked_distributor_id).distinct() if user.linked_distributor_id else qs.none()
        return Response(TerritorySerializer(qs, many=True).data)

    def post(self, request):
        serializer = TerritorySerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        obj = serializer.save(company=request.user.company)
        push_audit_log(request.user.company, request.user, 'Territory Added', f'{obj.name} ({obj.city}, {obj.region})')
        return Response(TerritorySerializer(obj).data, status=status.HTTP_201_CREATED)


class DistributorListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('distributors:view', 'distributors:approve', 'orders:primary_approve', 'orders:primary_create', 'stock:view', 'retailers:manage', 'reports:view', 'users:manage'),
        'POST': ('distributors:approve', 'settings:manage'),
    }

    def get(self, request):
        user = request.user
        role = user.role
        qs = Distributor.objects.filter(company_id=user.company_id).select_related('territory').order_by('id')
        if (
            role.name in ('Distributor', 'Salesman')
            and not (role_has_permission(role, 'distributors:view') or role_has_permission(role, 'reports:view'))
        ):
            qs = qs.filter(pk=user.linked_distributor_id) if user.linked_distributor_id else qs.none()
        return Response(DistributorSerializer(qs, many=True).data)

    def post(self, request):
        serializer = DistributorSerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        dist = serializer.save(company=request.user.company)
        Warehouse.objects.create(
            distributor=dist,
            name=f'{dist.name[:100]} Main Godown',
            location=dist.territory.name,
        )
        push_audit_log(request.user.company, request.user, 'Distributor Added', f'{dist.code} - {dist.name}')
        return Response(DistributorSerializer(dist).data, status=status.HTTP_201_CREATED)


class DistributorStatusView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'distributors:approve'

    def patch(self, request, pk):
        dist = get_object_or_404(Distributor, pk=pk, company_id=request.user.company_id)
        new_status = request.data.get('status')
        allowed = {c for c, _ in Distributor.Status.choices}
        if new_status not in allowed:
            return Response({'status': f'Invalid status. Allowed: {", ".join(sorted(allowed))}.'}, status=400)
        dist.status = new_status
        dist.save(update_fields=['status'])
        push_audit_log(request.user.company, request.user, 'Distributor Status', f'{dist.code} -> {new_status}')
        return Response(DistributorSerializer(dist).data)


class BeatListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('retailers:view', 'retailers:manage', 'orders:secondary_create', 'users:manage'),
        'POST': ('retailers:manage', 'settings:manage', 'users:manage'),
    }

    def get(self, request):
        user = request.user
        role_name = user.role.name if user.role_id else ''
        qs = Beat.objects.filter(company_id=user.company_id).select_related('salesman').order_by('id')
        if role_name == 'Distributor':
            if user.linked_distributor_id:
                qs = qs.filter(
                    Q(salesman__linked_distributor_id=user.linked_distributor_id)
                    | Q(retailers__distributor_id=user.linked_distributor_id)
                ).distinct()
            else:
                qs = qs.none()
        elif role_name == 'Salesman':
            qs = qs.filter(
                Q(salesman_id=user.id) | Q(salesman__linked_distributor_id=user.linked_distributor_id)
            ).distinct() if user.linked_distributor_id else qs.filter(salesman_id=user.id)
        elif role_name == 'Retailer':
            qs = qs.filter(retailers__id=user.linked_retailer_id).distinct() if user.linked_retailer_id else qs.none()
        return Response(BeatSerializer(qs, many=True).data)

    def post(self, request):
        serializer = BeatSerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        beat = serializer.save(company=request.user.company)
        push_audit_log(request.user.company, request.user, 'Beat Created', beat.name)
        return Response(BeatSerializer(beat).data, status=status.HTTP_201_CREATED)


class RetailerListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('retailers:view', 'retailers:manage', 'orders:secondary_create', 'orders:secondary_manage', 'users:manage'),
        'POST': 'retailers:manage',
    }

    def get(self, request):
        qs = Retailer.objects.filter(distributor__company_id=request.user.company_id).select_related('distributor', 'beat').order_by('id')
        role_name = request.user.role.name if request.user.role_id else ''
        if role_name in ('Distributor', 'Salesman'):
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        elif role_name == 'Retailer':
            qs = qs.filter(pk=request.user.linked_retailer_id) if request.user.linked_retailer_id else qs.none()
        return Response(RetailerSerializer(qs, many=True).data)

    def post(self, request):
        data = request.data.copy()
        if request.user.role.name in ('Distributor', 'Salesman') and request.user.linked_distributor_id:
            data['distributor'] = request.user.linked_distributor_id
        serializer = RetailerSerializer(data=data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        ret = serializer.save()
        push_audit_log(request.user.company, request.user, 'Retailer Added', f'{ret.name} ({ret.type})')
        return Response(RetailerSerializer(ret).data, status=status.HTTP_201_CREATED)


class CategoryListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('products:view', 'products:manage', 'schemes:view', 'stock:view', 'orders:primary_create', 'orders:secondary_create', 'reports:view'),
        'POST': ('products:manage', 'settings:manage'),
    }

    def get(self, request):
        qs = Category.objects.filter(company_id=request.user.company_id).order_by('id')
        return Response(CategorySerializer(qs, many=True).data)

    def post(self, request):
        serializer = CategorySerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        cat = serializer.save(company=request.user.company)
        return Response(CategorySerializer(cat).data, status=status.HTTP_201_CREATED)


class ProductListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('products:view', 'products:manage', 'stock:view', 'orders:primary_create', 'orders:secondary_create', 'schemes:view', 'reports:view'),
        'POST': 'products:manage',
    }

    def get(self, request):
        qs = Product.objects.filter(company_id=request.user.company_id).select_related('category').order_by('id')
        return Response(ProductSerializer(qs, many=True).data)

    def post(self, request):
        serializer = ProductSerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        prod = serializer.save(company=request.user.company)
        push_audit_log(request.user.company, request.user, 'Product Added', f'{prod.sku} - {prod.name}')
        return Response(ProductSerializer(prod).data, status=status.HTTP_201_CREATED)


class ProductDetailView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'products:manage'

    def patch(self, request, pk):
        prod = get_object_or_404(Product, pk=pk, company_id=request.user.company_id)
        serializer = ProductSerializer(prod, data=request.data, partial=True, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        push_audit_log(request.user.company, request.user, 'Product Updated', f'{updated.sku} - {updated.status}')
        return Response(ProductSerializer(updated).data)


class WarehouseListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('stock:view', 'stock:manage', 'distributors:approve'),
        'POST': 'stock:manage',
    }

    def get(self, request):
        qs = Warehouse.objects.filter(distributor__company_id=request.user.company_id).select_related('distributor').order_by('id')
        if request.user.role.name == 'Distributor':
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(WarehouseSerializer(qs, many=True).data)

    def post(self, request):
        data = request.data.copy()
        if request.user.role.name == 'Distributor' and request.user.linked_distributor_id:
            data['distributor'] = request.user.linked_distributor_id
        serializer = WarehouseSerializer(data=data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        wh = serializer.save()
        return Response(WarehouseSerializer(wh).data, status=status.HTTP_201_CREATED)


class BatchListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('stock:view', 'stock:manage', 'distributors:approve'),
        'POST': 'stock:manage',
    }

    def get(self, request):
        qs = Batch.objects.filter(warehouse__distributor__company_id=request.user.company_id).select_related(
            'product', 'warehouse__distributor'
        ).order_by('expiry', 'id')
        if request.user.role.name == 'Distributor':
            qs = qs.filter(warehouse__distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(BatchSerializer(qs, many=True).data)

    def post(self, request):
        data = request.data.copy()
        if not data.get('warehouse'):
            dist = _resolve_distributor_for_user(request.user, data.get('distributor_id'))
            wh = Warehouse.objects.filter(distributor_id=dist.id).order_by('id').first()
            if wh is None:
                wh = Warehouse.objects.create(
                    distributor=dist,
                    name=f'{dist.name[:100]} Main Godown',
                    location=dist.territory.name,
                )
            data['warehouse'] = wh.id

        serializer = BatchSerializer(data=data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        if request.user.role.name == 'Distributor':
            if not request.user.linked_distributor_id or serializer.validated_data['warehouse'].distributor_id != request.user.linked_distributor_id:
                raise PermissionDenied('Cannot add stock to another distributor warehouse.')

        with transaction.atomic():
            batch = serializer.save()
            dist_batch_no = f'{batch.batch_no}-D{batch.warehouse.distributor_id}'
            inv, created = DistributorInventory.objects.select_for_update().get_or_create(
                distributor=batch.warehouse.distributor,
                product=batch.product,
                distributor_batch_no=dist_batch_no,
                defaults={
                    'source_warehouse': batch.warehouse,
                    'original_batch_no': batch.batch_no,
                    'warehouse_batch_no': batch.batch_no,
                    'quantity_received': batch.qty,
                    'available_quantity': batch.qty,
                    'expiry_date': batch.expiry,
                    'stock_status': DistributorInventory.StockStatus.AVAILABLE,
                },
            )
            if not created:
                inv.quantity_received += batch.qty
                inv.available_quantity += batch.qty
                inv.stock_status = DistributorInventory.StockStatus.AVAILABLE
                inv.save(update_fields=['quantity_received', 'available_quantity', 'stock_status', 'updated_date'])

            push_audit_log(
                request.user.company,
                request.user,
                'Stock Batch Added',
                f'{batch.product.sku} / {batch.batch_no} (+{batch.qty})',
            )
        return Response(BatchSerializer(batch).data, status=status.HTTP_201_CREATED)


class BatchAdjustView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'stock:manage'

    def post(self, request, pk):
        batch = get_object_or_404(
            Batch.objects.select_related('warehouse__distributor', 'product'),
            pk=pk,
            warehouse__distributor__company_id=request.user.company_id,
        )
        if request.user.role.name == 'Distributor':
            if not request.user.linked_distributor_id or batch.warehouse.distributor_id != request.user.linked_distributor_id:
                raise PermissionDenied('Cannot adjust stock belonging to another distributor.')

        try:
            delta = int(request.data.get('delta', 0))
        except (TypeError, ValueError):
            return Response({'delta': 'Enter a valid integer delta.'}, status=400)

        reason = (request.data.get('reason') or 'Adjustment').strip()
        with transaction.atomic():
            locked = Batch.objects.select_for_update().get(pk=batch.pk)
            next_qty = locked.qty + delta
            if next_qty < 0:
                return Response({'delta': 'Adjustment would reduce stock below zero.'}, status=400)
            locked.qty = next_qty
            locked.save(update_fields=['qty'])

            dist_batch_no = f'{locked.batch_no}-D{batch.warehouse.distributor_id}'
            inv = DistributorInventory.objects.select_for_update().filter(
                distributor_id=batch.warehouse.distributor_id,
                product_id=batch.product_id,
                distributor_batch_no=dist_batch_no,
            ).first()
            if inv:
                inv.available_quantity = max(0, inv.available_quantity + delta)
                if delta < 0:
                    inv.quantity_damaged += abs(delta)
                else:
                    inv.quantity_received += delta
                inv.stock_status = (
                    DistributorInventory.StockStatus.OUT_OF_STOCK
                    if inv.available_quantity == 0
                    else DistributorInventory.StockStatus.AVAILABLE
                )
                inv.save()

            push_audit_log(
                request.user.company,
                request.user,
                'Stock Adjusted',
                f'{batch.batch_no} delta {delta:+d} ({reason})',
            )
        return Response(BatchSerializer(locked).data)


class SchemeListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('schemes:view', 'schemes:manage'),
        'POST': 'schemes:manage',
    }

    def get(self, request):
        qs = Scheme.objects.filter(company_id=request.user.company_id).prefetch_related('products').order_by('-id')
        return Response(SchemeSerializer(qs, many=True).data)

    def post(self, request):
        serializer = SchemeSerializer(data=request.data, context={'company': request.user.company})
        serializer.is_valid(raise_exception=True)
        scheme = serializer.save(company=request.user.company)
        push_audit_log(request.user.company, request.user, 'Offer Created', scheme.name)
        return Response(SchemeSerializer(scheme).data, status=status.HTTP_201_CREATED)


class SchemeToggleView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'schemes:manage'

    def patch(self, request, pk):
        scheme = get_object_or_404(Scheme, pk=pk, company_id=request.user.company_id)
        scheme.status = Scheme.Status.INACTIVE if scheme.status == Scheme.Status.ACTIVE else Scheme.Status.ACTIVE
        scheme.save(update_fields=['status'])
        push_audit_log(request.user.company, request.user, 'Offer Status Updated', f'{scheme.name} -> {scheme.status}')
        return Response(SchemeSerializer(scheme).data)


class OrderListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('orders:primary_approve', 'orders:primary_create', 'orders:secondary_manage', 'orders:secondary_create'),
        'POST': ('orders:primary_create', 'orders:secondary_create'),
    }

    def get(self, request):
        qs = _scoped_orders_qs(request.user).order_by('-id')
        order_type = request.query_params.get('type')
        if order_type in (Order.OrderType.PRIMARY, Order.OrderType.SECONDARY):
            qs = qs.filter(type=order_type)
        return Response(OrderSerializer(qs, many=True).data)

    def post(self, request):
        order_type = request.data.get('type')
        if order_type not in (Order.OrderType.PRIMARY, Order.OrderType.SECONDARY):
            return Response({'type': "Order type must be 'P' (Primary) or 'S' (Secondary)."}, status=400)

        if order_type == Order.OrderType.PRIMARY and not role_has_permission(request.user.role, 'orders:primary_create'):
            raise PermissionDenied('You do not have permission to create primary orders.')
        if order_type == Order.OrderType.SECONDARY and not role_has_permission(request.user.role, 'orders:secondary_create'):
            raise PermissionDenied('You do not have permission to create secondary orders.')

        lines = request.data.get('items') or []
        notes = request.data.get('notes') or ''

        if order_type == Order.OrderType.PRIMARY:
            dist = _resolve_distributor_for_user(request.user, request.data.get('distributor_id'))
            retailer = None
        else:
            retailer = _resolve_retailer_for_user(request.user, request.data.get('retailer_id'))
            dist = retailer.distributor
            if request.user.role.name in ('Distributor', 'Salesman') and request.user.linked_distributor_id:
                if dist.id != request.user.linked_distributor_id:
                    raise PermissionDenied('Retailer does not belong to your linked distributor.')

        order = create_order_with_items(request.user.company, request.user, order_type, dist, retailer, lines, notes)
        return Response(OrderSerializer(order).data, status=status.HTTP_201_CREATED)


class OrderStatusView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('orders:primary_approve', 'orders:secondary_manage')

    def patch(self, request, pk):
        order = get_object_or_404(_scoped_orders_qs(request.user), pk=pk)
        next_status = request.data.get('status')
        if order.type == Order.OrderType.PRIMARY:
            if not role_has_permission(request.user.role, 'orders:primary_approve'):
                raise PermissionDenied('Company Manager approval permission required for primary orders.')
            if next_status not in (Order.Status.APPROVED, Order.Status.DISPATCHED, Order.Status.REJECTED):
                return Response({'status': 'Invalid status transition for primary order.'}, status=400)
        else:
            if not role_has_permission(request.user.role, 'orders:secondary_manage'):
                raise PermissionDenied('Secondary order management permission required.')
            if next_status not in (Order.Status.REJECTED, Order.Status.CANCELLED):
                return Response({'status': 'Use bill-dispatch endpoint to fulfill secondary orders.'}, status=400)

        order.status = next_status
        order.save(update_fields=['status'])
        push_audit_log(request.user.company, request.user, f'Order {next_status}', order.order_no)
        return Response(OrderSerializer(order).data)


class OrderGrnView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'orders:primary_create'

    def post(self, request, pk):
        order = get_object_or_404(_scoped_orders_qs(request.user), pk=pk)
        updated = receive_primary_order_grn(order, request.user)
        return Response(OrderSerializer(updated).data)


class OrderBillDispatchView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('orders:secondary_manage', 'invoices:create')

    def post(self, request, pk):
        order = get_object_or_404(_scoped_orders_qs(request.user), pk=pk)
        driver = None
        driver_id = request.data.get('driver_id')
        if driver_id is not None and str(driver_id).strip() != '':
            driver_pk = _parse_positive_int(driver_id, 'driver_id')
            driver = get_object_or_404(User, pk=driver_pk, company_id=request.user.company_id)
        else:
            driver = User.objects.filter(
                company_id=request.user.company_id,
                role__name='Delivery Staff',
                status=User.Status.ACTIVE,
            ).order_by('id').first()
        vehicle = request.data.get('vehicle') or ''
        updated_order, invoice, dispatch = bill_and_dispatch_secondary_order(order, request.user, driver=driver, vehicle=vehicle)
        return Response(
            {
                'order': OrderSerializer(updated_order).data,
                'invoice': InvoiceSerializer(invoice).data,
                'dispatch': DispatchSerializer(dispatch).data,
            },
            status=status.HTTP_201_CREATED,
        )


class InvoiceListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('invoices:view', 'payments:record', 'reports:view')

    def get(self, request):
        qs = _scoped_invoices_qs(request.user).order_by('-id')
        return Response(InvoiceSerializer(qs, many=True).data)


class PaymentListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('invoices:view', 'payments:record', 'reports:view'),
        'POST': 'payments:record',
    }

    def get(self, request):
        invoices = _scoped_invoices_qs(request.user)
        qs = Payment.objects.filter(invoice__in=invoices).select_related('invoice', 'recorded_by_user').order_by('-id')
        return Response(PaymentSerializer(qs, many=True).data)

    def post(self, request):
        invoice_pk = _parse_positive_int(request.data.get('invoice_id'), 'invoice_id')
        invoice = get_object_or_404(_scoped_invoices_qs(request.user), pk=invoice_pk)
        mode = request.data.get('mode')
        allowed_modes = {c for c, _ in Payment.Mode.choices}
        if mode not in allowed_modes:
            return Response({'mode': f'Payment mode must be one of {", ".join(sorted(allowed_modes))}.'}, status=400)
        try:
            amount = Decimal(str(request.data.get('amount') or '0'))
        except Exception:
            return Response({'amount': 'Invalid payment amount.'}, status=400)
        ref_no = request.data.get('ref_no') or ''
        payment = record_invoice_payment(invoice, request.user, mode, amount, ref_no)
        invoice.refresh_from_db()
        return Response(
            {
                'payment': PaymentSerializer(payment).data,
                'invoice': InvoiceSerializer(invoice).data,
            },
            status=status.HTTP_201_CREATED,
        )


class ClaimListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('claims:create', 'claims:approve'),
        'POST': 'claims:create',
    }

    def get(self, request):
        qs = Claim.objects.filter(distributor__company_id=request.user.company_id).select_related('distributor').order_by('-id')
        if request.user.role.name == 'Distributor':
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(ClaimSerializer(qs, many=True).data)

    def post(self, request):
        dist = _resolve_distributor_for_user(request.user, request.data.get('distributor_id'))
        serializer = ClaimSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        claim = serializer.save(distributor=dist, date=timezone.localdate(), status=Claim.Status.PENDING)
        push_audit_log(request.user.company, request.user, 'Claim Raised', f'{claim.type} for {claim.amount}')
        return Response(ClaimSerializer(claim).data, status=status.HTTP_201_CREATED)


class ClaimResolveView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'claims:approve'

    def post(self, request, pk):
        claim = get_object_or_404(Claim, pk=pk, distributor__company_id=request.user.company_id)
        decision = request.data.get('status')
        updated_claim, credit_note = resolve_claim_decision(claim, request.user, decision)
        return Response(
            {
                'claim': ClaimSerializer(updated_claim).data,
                'credit_note': CreditNoteSerializer(credit_note).data if credit_note else None,
            }
        )


class CreditNoteListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('credit_notes:view', 'claims:approve')

    def get(self, request):
        qs = CreditNote.objects.filter(company_id=request.user.company_id).order_by('-id')
        if request.user.role.name == 'Distributor':
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(CreditNoteSerializer(qs, many=True).data)


class DispatchListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('dispatches:view', 'dispatches:update')

    def get(self, request):
        qs = Dispatch.objects.filter(order__company_id=request.user.company_id).select_related('order', 'invoice', 'driver').prefetch_related('order__items__product').order_by('-id')
        role_name = request.user.role.name
        if role_name == 'Distributor':
            qs = qs.filter(order__distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        elif role_name == 'Delivery Staff':
            qs = qs.filter(Q(driver_id=request.user.id) | Q(driver__isnull=True))
        return Response(DispatchSerializer(qs, many=True).data)


class DispatchDeliverView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'dispatches:update'

    def post(self, request, pk):
        dispatch = get_object_or_404(Dispatch.objects.select_related('order'), pk=pk, order__company_id=request.user.company_id)
        if request.user.role.name == 'Delivery Staff' and dispatch.driver_id not in (None, request.user.id):
            raise PermissionDenied('This delivery is assigned to another driver.')
        pod_note = (request.data.get('pod_note') or '').strip()
        if not pod_note:
            return Response({'pod_note': 'Receiver name / OTP proof is required.'}, status=400)

        with transaction.atomic():
            dispatch.status = Dispatch.Status.DELIVERED
            dispatch.pod_note = pod_note
            dispatch.delivered_at = timezone.localdate()
            if dispatch.driver_id is None:
                dispatch.driver = request.user
            dispatch.save(update_fields=['status', 'pod_note', 'delivered_at', 'driver'])

            dispatch.order.status = Order.Status.DELIVERED
            dispatch.order.save(update_fields=['status'])
            push_audit_log(request.user.company, request.user, f'Delivered ({dispatch.order.order_no})', f'POD: {pod_note}')
        return Response(DispatchSerializer(dispatch).data)


class DispatchFailView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'dispatches:update'

    def post(self, request, pk):
        dispatch = get_object_or_404(Dispatch.objects.select_related('order'), pk=pk, order__company_id=request.user.company_id)
        if request.user.role.name == 'Delivery Staff' and dispatch.driver_id not in (None, request.user.id):
            raise PermissionDenied('This delivery is assigned to another driver.')
        reason = (request.data.get('pod_note') or '').strip()
        if not reason:
            return Response({'pod_note': 'Failure reason is required.'}, status=400)

        dispatch.status = Dispatch.Status.FAILED
        dispatch.pod_note = reason
        dispatch.save(update_fields=['status', 'pod_note'])
        push_audit_log(request.user.company, request.user, f'Delivery Failed ({dispatch.order.order_no})', reason)
        return Response(DispatchSerializer(dispatch).data)


class ReportsSummaryView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'reports:view'

    def get(self, request):
        cid = request.user.company_id
        today = timezone.localdate()

        orders_qs = Order.objects.filter(company_id=cid)
        invoices_qs = Invoice.objects.filter(company_id=cid)
        batches_qs = Batch.objects.filter(warehouse__distributor__company_id=cid)

        primary_sales = invoices_qs.filter(order_type=Order.OrderType.PRIMARY).aggregate(s=Sum('total'))['s'] or Decimal('0')
        secondary_sales = invoices_qs.filter(order_type=Order.OrderType.SECONDARY).aggregate(s=Sum('total'))['s'] or Decimal('0')
        total_gst = invoices_qs.aggregate(s=Sum('tax_total'))['s'] or Decimal('0')
        total_collected = invoices_qs.aggregate(s=Sum('paid_amount'))['s'] or Decimal('0')
        total_invoiced = invoices_qs.aggregate(s=Sum('total'))['s'] or Decimal('0')
        total_outstanding = max(Decimal('0'), total_invoiced - total_collected)

        ageing = {'0_30': Decimal('0'), '31_60': Decimal('0'), '60_plus': Decimal('0')}
        for inv in invoices_qs.exclude(status=Invoice.Status.PAID):
            pending = max(Decimal('0'), inv.total - inv.paid_amount)
            days = max(0, (today - inv.date).days)
            if days <= 30:
                ageing['0_30'] += pending
            elif days <= 60:
                ageing['31_60'] += pending
            else:
                ageing['60_plus'] += pending

        low_stock_count = batches_qs.filter(qty__lte=F('product__reorder_level')).count()
        near_expiry_count = batches_qs.filter(qty__gt=0, expiry__lte=today + timedelta(days=60)).count()

        return Response(
            {
                'company_id': cid,
                'orders_total': orders_qs.count(),
                'primary_sales': str(primary_sales),
                'secondary_sales': str(secondary_sales),
                'total_gst': str(total_gst),
                'total_collected': str(total_collected),
                'total_outstanding': str(total_outstanding),
                'ageing': {k: str(v) for k, v in ageing.items()},
                'low_stock_batches': low_stock_count,
                'near_expiry_batches': near_expiry_count,
                'claims_pending': Claim.objects.filter(distributor__company_id=cid, status=Claim.Status.PENDING).count(),
            }
        )


class AuditLogListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('reports:view', 'settings:manage')

    def get(self, request):
        qs = AuditLog.objects.filter(company_id=request.user.company_id).order_by('-id')[:200]
        return Response(AuditLogSerializer(qs, many=True).data)


# ─── Distributor-to-Distributor Transfer Views (Distributor_DOC.docx) ────────

class TransferInventoryListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('stock:view', 'stock:manage')

    def get(self, request):
        qs = DistributorInventory.objects.filter(distributor__company_id=request.user.company_id).select_related(
            'distributor__territory', 'product'
        )
        if request.user.role.name == 'Distributor':
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(DistributorInventorySerializer(qs, many=True).data)


class TransferDemandListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('stock:view', 'stock:manage'),
        'POST': 'stock:manage',
    }

    def get(self, request):
        qs = DistributorDemand.objects.filter(distributor__company_id=request.user.company_id).select_related(
            'distributor__territory', 'product'
        )
        if request.user.role.name == 'Distributor':
            qs = qs.filter(distributor_id=request.user.linked_distributor_id) if request.user.linked_distributor_id else qs.none()
        return Response(DistributorDemandSerializer(qs, many=True).data)

    def post(self, request):
        dist = _resolve_distributor_for_user(request.user, request.data.get('distributor_id'))
        prod_pk = _parse_positive_int(request.data.get('product_id'), 'product_id')
        product = get_object_or_404(Product, pk=prod_pk, company_id=request.user.company_id)
        try:
            req_qty = int(request.data.get('required_quantity') or 0)
        except (TypeError, ValueError):
            return Response({'required_quantity': 'Enter a valid positive integer.'}, status=400)
        if req_qty <= 0:
            return Response({'required_quantity': 'Required quantity must be greater than zero.'}, status=400)

        priority = request.data.get('priority') or DistributorDemand.Priority.MEDIUM
        demand = DistributorDemand.objects.create(
            distributor=dist,
            product=product,
            required_quantity=req_qty,
            fulfilled_quantity=0,
            remaining_quantity=req_qty,
            priority=priority,
            demand_status=DistributorDemand.Status.OPEN,
            requested_date=timezone.localdate(),
            required_by_date=request.data.get('required_by_date') or None,
            created_by=request.user,
            updated_by=request.user,
        )
        push_audit_log(request.user.company, request.user, 'Demand Created', f'{dist.code} needs {req_qty} of {product.sku}')
        return Response(DistributorDemandSerializer(demand).data, status=status.HTTP_201_CREATED)


class TransferStockBoardView(APIView):
    """
    Show eligible stock from OTHER distributors inside the SAME company,
    matching the same Product, Region, and City, with available_quantity > 0.
    """

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('stock:view', 'stock:manage')

    def get(self, request):
        requesting_dist = _resolve_distributor_for_user(request.user, request.query_params.get('distributor_id'))
        ter = requesting_dist.territory
        city = (ter.city or '').strip()
        if not city:
            return Response(
                {'detail': 'Requesting distributor territory does not have an explicit city configured.'},
                status=400,
            )

        qs = (
            DistributorInventory.objects.filter(
                distributor__company_id=request.user.company_id,
                distributor__status=Distributor.Status.ACTIVE,
                distributor__territory__region__iexact=ter.region.strip(),
                available_quantity__gt=0,
            )
            .exclude(distributor_id=requesting_dist.id)
            .select_related('distributor__territory', 'product')
        )
        product_id = request.query_params.get('product_id')
        if product_id is not None and str(product_id).strip() != '':
            prod_pk = _parse_positive_int(product_id, 'product_id')
            qs = qs.filter(product_id=prod_pk)

        eligible = [
            inv
            for inv in qs
            if (inv.distributor.territory.city or '').strip().lower() == city.lower()
        ]
        return Response(DistributorInventorySerializer(eligible, many=True).data)


class TransferRequestListCreateView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': ('stock:view', 'stock:manage'),
        'POST': 'stock:manage',
    }

    def get(self, request):
        qs = DistributorTransfer.objects.filter(from_distributor__company_id=request.user.company_id).select_related(
            'from_distributor', 'to_distributor', 'product'
        )
        if request.user.role.name == 'Distributor':
            if request.user.linked_distributor_id:
                did = request.user.linked_distributor_id
                qs = qs.filter(Q(from_distributor_id=did) | Q(to_distributor_id=did))
            else:
                qs = qs.none()
        return Response(DistributorTransferSerializer(qs, many=True).data)

    def post(self, request):
        to_dist = _resolve_distributor_for_user(request.user, request.data.get('to_distributor_id'))
        source_inv_pk = _parse_positive_int(request.data.get('source_inventory_id'), 'source_inventory_id')
        source_inv = get_object_or_404(
            DistributorInventory,
            pk=source_inv_pk,
            distributor__company_id=request.user.company_id,
        )
        demand = None
        raw_demand_id = request.data.get('demand_id')
        if raw_demand_id is not None and str(raw_demand_id).strip() != '':
            demand_pk = _parse_positive_int(raw_demand_id, 'demand_id')
            demand = get_object_or_404(
                DistributorDemand,
                pk=demand_pk,
                distributor__company_id=request.user.company_id,
            )
        try:
            req_qty = int(request.data.get('requested_quantity') or 0)
        except (TypeError, ValueError):
            return Response({'requested_quantity': 'Enter a valid quantity.'}, status=400)

        transfer = create_transfer_request(
            to_dist=to_dist,
            source_inv=source_inv,
            requested_qty=req_qty,
            user=request.user,
            demand=demand,
            remarks=request.data.get('remarks') or '',
        )
        return Response(DistributorTransferSerializer(transfer).data, status=status.HTTP_201_CREATED)


class TransferApproveView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'stock:manage'

    def post(self, request, pk):
        transfer = get_object_or_404(DistributorTransfer, pk=pk, from_distributor__company_id=request.user.company_id)
        if request.user.role.name == 'Distributor' and request.user.linked_distributor_id != transfer.from_distributor_id:
            raise PermissionDenied('Only the source distributor or company manager can approve this transfer.')
        updated = approve_transfer_request(transfer, request.user)
        return Response(DistributorTransferSerializer(updated).data)


class TransferCompleteView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'stock:manage'

    def post(self, request, pk):
        transfer = get_object_or_404(DistributorTransfer, pk=pk, from_distributor__company_id=request.user.company_id)
        if request.user.role.name == 'Distributor' and request.user.linked_distributor_id not in (
            transfer.from_distributor_id,
            transfer.to_distributor_id,
        ):
            raise PermissionDenied('You cannot complete a transfer unrelated to your distributor.')
        updated = complete_transfer_request(transfer, request.user)
        return Response(DistributorTransferSerializer(updated).data)


class TransferRejectCancelView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'stock:manage'

    def post(self, request, pk, action_type):
        transfer = get_object_or_404(DistributorTransfer, pk=pk, from_distributor__company_id=request.user.company_id)
        if transfer.transfer_status not in (DistributorTransfer.Status.REQUESTED, DistributorTransfer.Status.APPROVED):
            return Response({'detail': 'Only open transfers can be rejected or cancelled.'}, status=400)

        if request.user.role.name == 'Distributor':
            if action_type == 'reject' and request.user.linked_distributor_id != transfer.from_distributor_id:
                raise PermissionDenied('Only the source distributor can reject this transfer.')
            if action_type == 'cancel' and request.user.linked_distributor_id != transfer.to_distributor_id:
                raise PermissionDenied('Only the requesting distributor can cancel this transfer.')

        transfer.transfer_status = (
            DistributorTransfer.Status.REJECTED if action_type == 'reject' else DistributorTransfer.Status.CANCELLED
        )
        transfer.save(update_fields=['transfer_status'])
        DistributorTransferLog.objects.create(
            transfer=transfer,
            action=transfer.transfer_status,
            from_distributor=transfer.from_distributor,
            to_distributor=transfer.to_distributor,
            product=transfer.product,
            batch_no=transfer.source_distributor_batch,
            quantity=transfer.transfer_quantity,
            previous_source_quantity=transfer.source_inventory.available_quantity,
            new_source_quantity=transfer.source_inventory.available_quantity,
            previous_destination_quantity=0,
            new_destination_quantity=0,
            action_by=request.user,
            remarks=(request.data.get('remarks') or f'Transfer {transfer.transfer_status.lower()}'),
        )
        return Response(DistributorTransferSerializer(transfer).data)


class TransferLogListView(APIView):
    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('stock:view', 'stock:manage')

    def get(self, request):
        qs = DistributorTransferLog.objects.filter(from_distributor__company_id=request.user.company_id).select_related(
            'from_distributor', 'to_distributor', 'product', 'action_by'
        )
        if request.user.role.name == 'Distributor':
            if request.user.linked_distributor_id:
                did = request.user.linked_distributor_id
                qs = qs.filter(Q(from_distributor_id=did) | Q(to_distributor_id=did))
            else:
                qs = qs.none()
        return Response(DistributorTransferLogSerializer(qs, many=True).data)
