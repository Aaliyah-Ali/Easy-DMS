from django.core.exceptions import ValidationError
from django.db import models


class Territory(models.Model):
    """Geographic territories per company (`territories`), reconciling ER territory + Transfer region/city."""

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='territories',
    )
    name = models.CharField(max_length=120)
    region = models.CharField(max_length=100)
    city = models.CharField(max_length=100, blank=True, default='')

    class Meta:
        db_table = 'territories'
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'name'], name='uniq_territory_company_name'),
        ]

    def clean(self):
        if not (self.name or '').strip():
            raise ValidationError({'name': 'Territory name is required.'})
        if not (self.region or '').strip():
            raise ValidationError({'region': 'Region is required.'})
        if not (self.city or '').strip():
            raise ValidationError({'city': 'Explicit city is required for every territory.'})

    def __str__(self):
        return f'{self.name} ({self.region})'


class Distributor(models.Model):
    """Company-owned distributors (`distributors`)."""

    class Status(models.TextChoices):
        PENDING = 'Pending', 'Pending'
        ACTIVE = 'Active', 'Active'
        SUSPENDED = 'Suspended', 'Suspended'
        BLOCKED = 'Blocked', 'Blocked'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='distributors',
    )
    territory = models.ForeignKey(
        Territory,
        on_delete=models.PROTECT,
        db_column='territory_id',
        related_name='distributors',
    )
    code = models.CharField(max_length=40)
    name = models.CharField(max_length=200)
    gst_no = models.CharField(max_length=30, blank=True, default='')
    address = models.TextField()
    contact_person = models.CharField(max_length=150)
    phone = models.CharField(max_length=20)
    credit_limit = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)

    class Meta:
        db_table = 'distributors'
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'code'], name='uniq_dist_company_code'),
        ]

    def __str__(self):
        return f'{self.code} - {self.name}'


class Beat(models.Model):
    """Salesman route/beat schedules per company (`beats`)."""

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='beats',
    )
    salesman = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='salesman_id',
        related_name='beats',
    )
    name = models.CharField(max_length=150)
    route = models.CharField(max_length=255)

    class Meta:
        db_table = 'beats'
        ordering = ['id']

    def __str__(self):
        return self.name


class Retailer(models.Model):
    """Retail outlets linked to a Distributor and Beat (`retailers`, isolated via distributor.company_id)."""

    class Status(models.TextChoices):
        ACTIVE = 'Active', 'Active'
        BLOCKED = 'Blocked', 'Blocked'

    id = models.AutoField(primary_key=True)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='retailers',
    )
    beat = models.ForeignKey(
        Beat,
        on_delete=models.PROTECT,
        db_column='beat_id',
        related_name='retailers',
    )
    name = models.CharField(max_length=200)
    gst_no = models.CharField(max_length=30, blank=True, default='Unregistered')
    type = models.CharField(max_length=40, default='Chemist')
    address = models.TextField()
    phone = models.CharField(max_length=20)
    credit_limit = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)

    class Meta:
        db_table = 'retailers'
        ordering = ['id']

    def __str__(self):
        return self.name


class Category(models.Model):
    """Company-scoped product categories (`categories`)."""

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='categories',
    )
    name = models.CharField(max_length=120)
    brand_id = models.CharField(max_length=50, blank=True, default='BR-1')

    class Meta:
        db_table = 'categories'
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'name'], name='uniq_cat_company_name'),
        ]

    def __str__(self):
        return self.name


class Product(models.Model):
    """Company-scoped SKU catalog (`products`)."""

    class Status(models.TextChoices):
        ACTIVE = 'Active', 'Active'
        INACTIVE = 'Inactive', 'Inactive'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='products',
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        db_column='category_id',
        related_name='products',
    )
    sku = models.CharField(max_length=60)
    name = models.CharField(max_length=200)
    hsn = models.CharField(max_length=30, blank=True, default='')
    unit = models.CharField(max_length=40, default='Box')
    pack_size = models.CharField(max_length=80, blank=True, default='')
    mrp = models.DecimalField(max_digits=12, decimal_places=2)
    pts = models.DecimalField(max_digits=12, decimal_places=2)
    ptr = models.DecimalField(max_digits=12, decimal_places=2)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=12)
    reorder_level = models.PositiveIntegerField(default=10)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)

    class Meta:
        db_table = 'products'
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'sku'], name='uniq_prod_company_sku'),
        ]

    def __str__(self):
        return f'{self.sku} - {self.name}'


class Warehouse(models.Model):
    """Distributor warehouse (`warehouses`, isolated via distributor.company_id)."""

    id = models.AutoField(primary_key=True)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='warehouses',
    )
    name = models.CharField(max_length=150)
    location = models.CharField(max_length=200)

    class Meta:
        db_table = 'warehouses'
        ordering = ['id']

    def __str__(self):
        return f'{self.name} ({self.distributor.code})'


class Batch(models.Model):
    """Batch-level stock (`batches`, isolated via warehouse.distributor.company_id and product.company_id)."""

    id = models.AutoField(primary_key=True)
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        db_column='product_id',
        related_name='batches',
    )
    warehouse = models.ForeignKey(
        Warehouse,
        on_delete=models.PROTECT,
        db_column='warehouse_id',
        related_name='batches',
    )
    batch_no = models.CharField(max_length=80)
    expiry = models.DateField()
    qty = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'batches'
        ordering = ['expiry', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['warehouse', 'product', 'batch_no'],
                name='uniq_batch_wh_prod_no',
            ),
        ]

    def __str__(self):
        return f'{self.batch_no} ({self.product.sku}: {self.qty})'


class Scheme(models.Model):
    """Company promotional offers/schemes (`schemes` + `scheme_products`)."""

    class SchemeType(models.TextChoices):
        PERCENT_DISCOUNT = 'PERCENT_DISCOUNT', 'Percentage Discount'
        FREE_GOODS = 'FREE_GOODS', 'Free Goods'

    class Status(models.TextChoices):
        ACTIVE = 'Active', 'Active'
        INACTIVE = 'Inactive', 'Inactive'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='schemes',
    )
    name = models.CharField(max_length=200)
    type = models.CharField(max_length=30, choices=SchemeType.choices, default=SchemeType.PERCENT_DISCOUNT)
    start = models.DateField()
    end = models.DateField()
    products = models.ManyToManyField(Product, db_table='scheme_products', related_name='schemes')
    rule_json = models.JSONField(default=dict)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)

    class Meta:
        db_table = 'schemes'
        ordering = ['-id']

    def __str__(self):
        return self.name


class Order(models.Model):
    """Primary (`P`: Distributor <-> Company) and Secondary (`S`: Retailer <-> Distributor) orders."""

    class OrderType(models.TextChoices):
        PRIMARY = 'P', 'Primary'
        SECONDARY = 'S', 'Secondary'

    class Status(models.TextChoices):
        DRAFT = 'Draft', 'Draft'
        SUBMITTED = 'Submitted', 'Submitted'
        APPROVED = 'Approved', 'Approved'
        DISPATCHED = 'Dispatched', 'Dispatched'
        RECEIVED = 'Received', 'Received'
        DELIVERED = 'Delivered', 'Delivered'
        REJECTED = 'Rejected', 'Rejected'
        CANCELLED = 'Cancelled', 'Cancelled'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='orders',
    )
    order_no = models.CharField(max_length=60)
    type = models.CharField(max_length=1, choices=OrderType.choices)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='orders',
    )
    retailer = models.ForeignKey(
        Retailer,
        on_delete=models.PROTECT,
        db_column='retailer_id',
        related_name='orders',
        null=True,
        blank=True,
    )
    created_by_user = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='created_by_user_id',
        related_name='created_orders',
    )
    date = models.DateField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SUBMITTED)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    scheme_applied_name = models.CharField(max_length=200, blank=True, default='')
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'orders'
        ordering = ['-id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'order_no'], name='uniq_order_company_no'),
        ]

    def __str__(self):
        return self.order_no


class OrderItem(models.Model):
    """Line items for an order (`order_items`)."""

    id = models.AutoField(primary_key=True)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, db_column='order_id', related_name='items')
    product = models.ForeignKey(Product, on_delete=models.PROTECT, db_column='product_id', related_name='order_items')
    qty = models.PositiveIntegerField()
    free_qty = models.PositiveIntegerField(default=0)
    rate = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        db_table = 'order_items'
        ordering = ['id']


class Invoice(models.Model):
    """Tax invoices (`invoices`, company-scoped & linked to `orders`)."""

    class Status(models.TextChoices):
        UNPAID = 'Unpaid', 'Unpaid'
        PARTIAL = 'Partial', 'Partial'
        PAID = 'Paid', 'Paid'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='invoices',
    )
    order = models.ForeignKey(Order, on_delete=models.PROTECT, db_column='order_id', related_name='invoices')
    order_type = models.CharField(max_length=1, choices=Order.OrderType.choices)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='invoices',
    )
    retailer = models.ForeignKey(
        Retailer,
        on_delete=models.PROTECT,
        db_column='retailer_id',
        related_name='invoices',
        null=True,
        blank=True,
    )
    party_name = models.CharField(max_length=200)
    invoice_no = models.CharField(max_length=60)
    date = models.DateField()
    due_date = models.DateField()
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.UNPAID)

    class Meta:
        db_table = 'invoices'
        ordering = ['-id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'invoice_no'], name='uniq_inv_company_no'),
        ]

    def __str__(self):
        return self.invoice_no


class Payment(models.Model):
    """Invoice payments (`payments`, isolated via invoice.company_id)."""

    class Mode(models.TextChoices):
        CASH = 'Cash', 'Cash'
        UPI = 'UPI', 'UPI'
        BANK_TRANSFER = 'Bank Transfer', 'Bank Transfer'
        CHEQUE = 'Cheque', 'Cheque'

    id = models.AutoField(primary_key=True)
    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, db_column='invoice_id', related_name='payments')
    mode = models.CharField(max_length=30, choices=Mode.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    date = models.DateField()
    ref_no = models.CharField(max_length=120)
    recorded_by_user = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='recorded_by_user_id',
        related_name='recorded_payments',
    )

    class Meta:
        db_table = 'payments'
        ordering = ['-id']


class Claim(models.Model):
    """Distributor claims (`claims`, isolated via distributor.company_id)."""

    class ClaimType(models.TextChoices):
        DAMAGED = 'Damaged', 'Damaged'
        EXPIRED = 'Expired', 'Expired'
        SCHEME = 'Scheme', 'Scheme'
        FREIGHT = 'Freight', 'Freight'

    class Status(models.TextChoices):
        PENDING = 'Pending', 'Pending'
        APPROVED = 'Approved', 'Approved'
        REJECTED = 'Rejected', 'Rejected'

    id = models.AutoField(primary_key=True)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='claims',
    )
    type = models.CharField(max_length=20, choices=ClaimType.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    date = models.DateField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reason = models.TextField()
    proof = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'claims'
        ordering = ['-id']


class CreditNote(models.Model):
    """Credit notes (`credit_notes`, company-scoped)."""

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='credit_notes',
    )
    note_no = models.CharField(max_length=60)
    invoice = models.ForeignKey(
        Invoice,
        on_delete=models.SET_NULL,
        db_column='invoice_id',
        related_name='credit_notes',
        null=True,
        blank=True,
    )
    claim = models.ForeignKey(
        Claim,
        on_delete=models.SET_NULL,
        db_column='claim_id',
        related_name='credit_notes',
        null=True,
        blank=True,
    )
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='credit_notes',
    )
    party_name = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    date = models.DateField()
    reason = models.TextField()

    class Meta:
        db_table = 'credit_notes'
        ordering = ['-id']
        constraints = [
            models.UniqueConstraint(fields=['company', 'note_no'], name='uniq_cn_company_no'),
        ]


class Dispatch(models.Model):
    """Secondary order delivery & proof-of-delivery (`dispatches`, isolated via order.company_id)."""

    class Status(models.TextChoices):
        READY = 'Ready', 'Ready'
        OUT_FOR_DELIVERY = 'Out for Delivery', 'Out for Delivery'
        DELIVERED = 'Delivered', 'Delivered'
        FAILED = 'Failed', 'Failed'

    id = models.AutoField(primary_key=True)
    order = models.ForeignKey(Order, on_delete=models.PROTECT, db_column='order_id', related_name='dispatches')
    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, db_column='invoice_id', related_name='dispatches')
    retailer_name = models.CharField(max_length=200)
    address = models.TextField()
    phone = models.CharField(max_length=20)
    driver = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        db_column='driver_id',
        related_name='assigned_dispatches',
        null=True,
        blank=True,
    )
    vehicle = models.CharField(max_length=80, blank=True, default='')
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.READY)
    pod_note = models.CharField(max_length=255, blank=True, default='')
    delivered_at = models.DateField(null=True, blank=True)

    class Meta:
        db_table = 'dispatches'
        ordering = ['-id']


class AuditLog(models.Model):
    """Company-scoped audit trail (`audit_logs`)."""

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.CASCADE,
        db_column='company_id',
        related_name='audit_logs',
    )
    date = models.DateField()
    user = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        db_column='user_id',
        related_name='audit_logs',
        null=True,
        blank=True,
    )
    user_name = models.CharField(max_length=150)
    role_name = models.CharField(max_length=100)
    action = models.CharField(max_length=120)
    details = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'audit_logs'
        ordering = ['-id']


# ─── Distributor-to-Distributor Transfer Tables (Distributor_DOC.docx) ────────

class DistributorInventory(models.Model):
    """
    Distributor batch-lineage inventory (`distributor_inventory`).
    Isolated via distributor.company_id and product.company_id; territory
    region/city comes strictly from `distributor.territory`.
    """

    class StockStatus(models.TextChoices):
        AVAILABLE = 'AVAILABLE', 'Available'
        LOW_STOCK = 'LOW_STOCK', 'Low Stock'
        OUT_OF_STOCK = 'OUT_OF_STOCK', 'Out of Stock'

    id = models.AutoField(primary_key=True)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='transfer_inventories',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        db_column='product_id',
        related_name='distributor_inventories',
    )
    source_warehouse = models.ForeignKey(
        Warehouse,
        on_delete=models.SET_NULL,
        db_column='source_warehouse_id',
        related_name='transfer_inventories',
        null=True,
        blank=True,
    )
    original_batch_no = models.CharField(max_length=80)
    warehouse_batch_no = models.CharField(max_length=80, blank=True, default='')
    source_distributor_batch_no = models.CharField(max_length=100, blank=True, default='')
    distributor_batch_no = models.CharField(max_length=100)
    quantity_received = models.PositiveIntegerField(default=0)
    quantity_sold = models.PositiveIntegerField(default=0)
    quantity_transferred_in = models.PositiveIntegerField(default=0)
    quantity_transferred_out = models.PositiveIntegerField(default=0)
    quantity_damaged = models.PositiveIntegerField(default=0)
    quantity_returned = models.PositiveIntegerField(default=0)
    reserved_quantity = models.PositiveIntegerField(default=0)
    available_quantity = models.PositiveIntegerField(default=0)
    expiry_date = models.DateField()
    stock_status = models.CharField(max_length=20, choices=StockStatus.choices, default=StockStatus.AVAILABLE)
    created_date = models.DateTimeField(auto_now_add=True)
    updated_date = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'distributor_inventory'
        ordering = ['expiry_date', 'id']


class DistributorDemand(models.Model):
    """Distributor product demand requests (`distributor_demands`)."""

    class Priority(models.TextChoices):
        LOW = 'LOW', 'Low'
        MEDIUM = 'MEDIUM', 'Medium'
        HIGH = 'HIGH', 'High'

    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Open'
        PARTIALLY_FULFILLED = 'PARTIALLY_FULFILLED', 'Partially Fulfilled'
        FULFILLED = 'FULFILLED', 'Fulfilled'
        CANCELLED = 'CANCELLED', 'Cancelled'

    id = models.AutoField(primary_key=True)
    distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='distributor_id',
        related_name='demands',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        db_column='product_id',
        related_name='distributor_demands',
    )
    required_quantity = models.PositiveIntegerField()
    fulfilled_quantity = models.PositiveIntegerField(default=0)
    remaining_quantity = models.PositiveIntegerField()
    priority = models.CharField(max_length=20, choices=Priority.choices, default=Priority.MEDIUM)
    demand_status = models.CharField(max_length=30, choices=Status.choices, default=Status.OPEN)
    requested_date = models.DateField()
    required_by_date = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='created_by_user_id',
        related_name='created_demands',
    )
    updated_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        db_column='updated_by_user_id',
        related_name='updated_demands',
        null=True,
        blank=True,
    )

    class Meta:
        db_table = 'distributor_demands'
        ordering = ['-id']


class DistributorTransfer(models.Model):
    """Same-company, same-region, same-city distributor stock transfers (`distributor_transfers`)."""

    class Status(models.TextChoices):
        REQUESTED = 'REQUESTED', 'Requested'
        APPROVED = 'APPROVED', 'Approved'
        COMPLETED = 'COMPLETED', 'Completed'
        REJECTED = 'REJECTED', 'Rejected'
        CANCELLED = 'CANCELLED', 'Cancelled'

    id = models.AutoField(primary_key=True)
    from_distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='from_distributor_id',
        related_name='outgoing_transfers',
    )
    to_distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='to_distributor_id',
        related_name='incoming_transfers',
    )
    demand = models.ForeignKey(
        DistributorDemand,
        on_delete=models.SET_NULL,
        db_column='demand_id',
        related_name='transfers',
        null=True,
        blank=True,
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        db_column='product_id',
        related_name='distributor_transfers',
    )
    source_inventory = models.ForeignKey(
        DistributorInventory,
        on_delete=models.PROTECT,
        db_column='source_inventory_id',
        related_name='outgoing_transfers',
    )
    destination_inventory = models.ForeignKey(
        DistributorInventory,
        on_delete=models.SET_NULL,
        db_column='destination_inventory_id',
        related_name='incoming_transfers',
        null=True,
        blank=True,
    )
    original_batch_no = models.CharField(max_length=80)
    source_distributor_batch = models.CharField(max_length=100)
    destination_distributor_batch = models.CharField(max_length=100, blank=True, default='')
    requested_quantity = models.PositiveIntegerField()
    available_quantity = models.PositiveIntegerField()
    transfer_quantity = models.PositiveIntegerField()
    remaining_demand = models.PositiveIntegerField(default=0)
    transfer_status = models.CharField(max_length=20, choices=Status.choices, default=Status.REQUESTED)
    requested_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='requested_by_user_id',
        related_name='requested_transfers',
    )
    approved_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        db_column='approved_by_user_id',
        related_name='approved_transfers',
        null=True,
        blank=True,
    )
    completed_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        db_column='completed_by_user_id',
        related_name='completed_transfers',
        null=True,
        blank=True,
    )
    requested_date = models.DateTimeField(auto_now_add=True)
    approved_date = models.DateTimeField(null=True, blank=True)
    completed_date = models.DateTimeField(null=True, blank=True)
    remarks = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'distributor_transfers'
        ordering = ['-id']


class DistributorTransferLog(models.Model):
    """Audit history for distributor-to-distributor transfers (`distributor_transfer_logs`)."""

    id = models.AutoField(primary_key=True)
    transfer = models.ForeignKey(
        DistributorTransfer,
        on_delete=models.CASCADE,
        db_column='transfer_id',
        related_name='logs',
    )
    action = models.CharField(max_length=40)
    from_distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='from_distributor_id',
        related_name='transfer_logs_out',
    )
    to_distributor = models.ForeignKey(
        Distributor,
        on_delete=models.PROTECT,
        db_column='to_distributor_id',
        related_name='transfer_logs_in',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        db_column='product_id',
        related_name='transfer_logs',
    )
    batch_no = models.CharField(max_length=100)
    quantity = models.PositiveIntegerField()
    previous_source_quantity = models.PositiveIntegerField()
    new_source_quantity = models.PositiveIntegerField()
    previous_destination_quantity = models.PositiveIntegerField()
    new_destination_quantity = models.PositiveIntegerField()
    action_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        db_column='action_by_user_id',
        related_name='transfer_actions',
    )
    action_date = models.DateTimeField(auto_now_add=True)
    remarks = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'distributor_transfer_logs'
        ordering = ['-id']
