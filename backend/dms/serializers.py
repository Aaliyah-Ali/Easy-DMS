from rest_framework import serializers

from accounts.models import User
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
    OrderItem,
    Payment,
    Product,
    Retailer,
    Scheme,
    Territory,
    Warehouse,
)


class TerritorySerializer(serializers.ModelSerializer):
    city = serializers.CharField(max_length=100, required=True, allow_blank=False)
    region = serializers.CharField(max_length=100, required=True, allow_blank=False)

    class Meta:
        model = Territory
        fields = ('id', 'company_id', 'name', 'region', 'city')
        read_only_fields = ('id', 'company_id')

    def validate_region(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Region is required.')
        return cleaned

    def validate_city(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Explicit city is required.')
        return cleaned

    def validate(self, attrs):
        company = self.context['company']
        name = attrs.get('name', getattr(self.instance, 'name', '')).strip()
        if not name:
            raise serializers.ValidationError({'name': 'Territory name is required.'})
        qs = Territory.objects.filter(company_id=company.id, name=name)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError({'name': 'Territory with this name already exists in your company.'})
        attrs['name'] = name
        return attrs


class DistributorSerializer(serializers.ModelSerializer):
    territory_name = serializers.CharField(source='territory.name', read_only=True)
    region = serializers.CharField(source='territory.region', read_only=True)
    city = serializers.CharField(source='territory.city', read_only=True)

    class Meta:
        model = Distributor
        fields = (
            'id',
            'company_id',
            'territory_id',
            'territory',
            'territory_name',
            'region',
            'city',
            'code',
            'name',
            'gst_no',
            'address',
            'contact_person',
            'phone',
            'credit_limit',
            'status',
        )
        read_only_fields = ('id', 'company_id', 'territory_id')

    def validate_territory(self, value):
        company = self.context['company']
        if value.company_id != company.id:
            raise serializers.ValidationError('Selected territory does not belong to your company.')
        return value

    def validate_code(self, value):
        company = self.context['company']
        code = value.strip().upper()
        qs = Distributor.objects.filter(company_id=company.id, code=code)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Distributor code already exists in your company.')
        return code


class BeatSerializer(serializers.ModelSerializer):
    salesman_name = serializers.CharField(source='salesman.name', read_only=True)

    class Meta:
        model = Beat
        fields = ('id', 'company_id', 'salesman', 'salesman_id', 'salesman_name', 'name', 'route')
        read_only_fields = ('id', 'company_id', 'salesman_id')

    def validate_salesman(self, value):
        company = self.context['company']
        if value.company_id != company.id:
            raise serializers.ValidationError('Selected salesman does not belong to your company.')
        if not value.role_id or value.role.name != 'Salesman':
            raise serializers.ValidationError('Selected user must have the Salesman role.')
        return value


class RetailerSerializer(serializers.ModelSerializer):
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)
    beat_name = serializers.CharField(source='beat.name', read_only=True)

    class Meta:
        model = Retailer
        fields = (
            'id',
            'distributor',
            'distributor_id',
            'distributor_name',
            'beat',
            'beat_id',
            'beat_name',
            'name',
            'gst_no',
            'type',
            'address',
            'phone',
            'credit_limit',
            'status',
        )
        read_only_fields = ('id', 'distributor_id', 'beat_id')

    def validate(self, attrs):
        company = self.context['company']
        distributor = attrs.get('distributor', getattr(self.instance, 'distributor', None))
        beat = attrs.get('beat', getattr(self.instance, 'beat', None))
        if distributor and distributor.company_id != company.id:
            raise serializers.ValidationError({'distributor': 'Distributor does not belong to your company.'})
        if beat and beat.company_id != company.id:
            raise serializers.ValidationError({'beat': 'Beat does not belong to your company.'})
        return attrs


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ('id', 'company_id', 'name', 'brand_id')
        read_only_fields = ('id', 'company_id')

    def validate_name(self, value):
        company = self.context['company']
        name = value.strip()
        qs = Category.objects.filter(company_id=company.id, name=name)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Category already exists in your company.')
        return name


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)

    class Meta:
        model = Product
        fields = (
            'id',
            'company_id',
            'category',
            'category_id',
            'category_name',
            'sku',
            'name',
            'hsn',
            'unit',
            'pack_size',
            'mrp',
            'pts',
            'ptr',
            'tax_rate',
            'reorder_level',
            'status',
        )
        read_only_fields = ('id', 'company_id', 'category_id')

    def validate_category(self, value):
        company = self.context['company']
        if value.company_id != company.id:
            raise serializers.ValidationError('Category does not belong to your company.')
        return value

    def validate_sku(self, value):
        company = self.context['company']
        sku = value.strip().upper()
        qs = Product.objects.filter(company_id=company.id, sku=sku)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Product SKU already exists in your company.')
        return sku


class WarehouseSerializer(serializers.ModelSerializer):
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)

    class Meta:
        model = Warehouse
        fields = ('id', 'distributor', 'distributor_id', 'distributor_name', 'name', 'location')
        read_only_fields = ('id', 'distributor_id')

    def validate_distributor(self, value):
        company = self.context['company']
        if value.company_id != company.id:
            raise serializers.ValidationError('Warehouse distributor does not belong to your company.')
        return value


class BatchSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    distributor_id = serializers.IntegerField(source='warehouse.distributor_id', read_only=True)

    class Meta:
        model = Batch
        fields = (
            'id',
            'product',
            'product_id',
            'product_name',
            'product_sku',
            'warehouse',
            'warehouse_id',
            'warehouse_name',
            'distributor_id',
            'batch_no',
            'expiry',
            'qty',
        )
        read_only_fields = ('id', 'product_id', 'warehouse_id', 'distributor_id')

    def validate(self, attrs):
        company = self.context['company']
        product = attrs.get('product', getattr(self.instance, 'product', None))
        warehouse = attrs.get('warehouse', getattr(self.instance, 'warehouse', None))
        if product and product.company_id != company.id:
            raise serializers.ValidationError({'product': 'Product does not belong to your company.'})
        if warehouse and warehouse.distributor.company_id != company.id:
            raise serializers.ValidationError({'warehouse': 'Warehouse does not belong to your company.'})
        return attrs


class SchemeSerializer(serializers.ModelSerializer):
    product_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        source='products',
        queryset=Product.objects.all(),
    )

    class Meta:
        model = Scheme
        fields = ('id', 'company_id', 'name', 'type', 'start', 'end', 'product_ids', 'rule_json', 'status')
        read_only_fields = ('id', 'company_id')

    def validate_product_ids(self, products):
        company = self.context['company']
        for prod in products:
            if prod.company_id != company.id:
                raise serializers.ValidationError('All scheme products must belong to your company.')
        if not products:
            raise serializers.ValidationError('Select at least one product.')
        return products

    def validate(self, attrs):
        start = attrs.get('start', getattr(self.instance, 'start', None))
        end = attrs.get('end', getattr(self.instance, 'end', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end': 'End date cannot be earlier than Start date.'})
        return attrs


class OrderItemSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)

    class Meta:
        model = OrderItem
        fields = ('id', 'order_id', 'product_id', 'product_name', 'product_sku', 'qty', 'free_qty', 'rate', 'discount', 'tax')


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    from_id = serializers.SerializerMethodField()
    to_id = serializers.SerializerMethodField()
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)
    retailer_name = serializers.CharField(source='retailer.name', read_only=True, default=None)

    class Meta:
        model = Order
        fields = (
            'id',
            'company_id',
            'order_no',
            'type',
            'distributor_id',
            'distributor_name',
            'retailer_id',
            'retailer_name',
            'from_id',
            'to_id',
            'created_by_user_id',
            'date',
            'status',
            'subtotal',
            'discount_total',
            'tax_total',
            'total',
            'scheme_applied_name',
            'notes',
            'items',
        )

    def get_from_id(self, obj):
        return obj.distributor_id if obj.type == Order.OrderType.PRIMARY else obj.retailer_id

    def get_to_id(self, obj):
        return 'COMPANY' if obj.type == Order.OrderType.PRIMARY else obj.distributor_id


class InvoiceSerializer(serializers.ModelSerializer):
    party_id = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = (
            'id',
            'company_id',
            'order_id',
            'order_type',
            'distributor_id',
            'retailer_id',
            'party_id',
            'party_name',
            'invoice_no',
            'date',
            'due_date',
            'subtotal',
            'discount_total',
            'tax_total',
            'total',
            'paid_amount',
            'status',
        )

    def get_party_id(self, obj):
        return obj.distributor_id if obj.order_type == Order.OrderType.PRIMARY else obj.retailer_id


class PaymentSerializer(serializers.ModelSerializer):
    invoice_no = serializers.CharField(source='invoice.invoice_no', read_only=True)
    recorded_by_name = serializers.CharField(source='recorded_by_user.name', read_only=True)

    class Meta:
        model = Payment
        fields = ('id', 'invoice_id', 'invoice_no', 'mode', 'amount', 'date', 'ref_no', 'recorded_by_user_id', 'recorded_by_name')


class ClaimSerializer(serializers.ModelSerializer):
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)

    class Meta:
        model = Claim
        fields = ('id', 'distributor_id', 'distributor_name', 'type', 'amount', 'date', 'status', 'reason', 'proof')
        read_only_fields = ('id', 'distributor_id', 'status', 'date')


class CreditNoteSerializer(serializers.ModelSerializer):
    class Meta:
        model = CreditNote
        fields = ('id', 'company_id', 'note_no', 'invoice_id', 'claim_id', 'distributor_id', 'party_name', 'amount', 'date', 'reason')


class DispatchSerializer(serializers.ModelSerializer):
    order_no = serializers.CharField(source='order.order_no', read_only=True)
    invoice_no = serializers.CharField(source='invoice.invoice_no', read_only=True)
    invoice_total = serializers.DecimalField(source='invoice.total', max_digits=12, decimal_places=2, read_only=True)
    driver_name = serializers.CharField(source='driver.name', read_only=True, default=None)
    items_summary = serializers.SerializerMethodField()

    class Meta:
        model = Dispatch
        fields = (
            'id',
            'order_id',
            'order_no',
            'invoice_id',
            'invoice_no',
            'invoice_total',
            'retailer_name',
            'address',
            'phone',
            'driver_id',
            'driver_name',
            'vehicle',
            'status',
            'pod_note',
            'delivered_at',
            'items_summary',
        )

    def get_items_summary(self, obj):
        return [
            {
                'item_id': item.id,
                'product_id': item.product_id,
                'product_name': item.product.name,
                'product_sku': item.product.sku,
                'qty': item.qty,
                'free_qty': item.free_qty,
            }
            for item in obj.order.items.select_related('product').all()
        ]


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = ('id', 'company_id', 'date', 'user_id', 'user_name', 'role_name', 'action', 'details', 'created_at')


class DistributorInventorySerializer(serializers.ModelSerializer):
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)
    distributor_code = serializers.CharField(source='distributor.code', read_only=True)
    region = serializers.CharField(source='distributor.territory.region', read_only=True)
    city = serializers.CharField(source='distributor.territory.city', read_only=True)
    territory_name = serializers.CharField(source='distributor.territory.name', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)

    class Meta:
        model = DistributorInventory
        fields = (
            'id',
            'distributor_id',
            'distributor_name',
            'distributor_code',
            'region',
            'city',
            'territory_name',
            'product_id',
            'product_name',
            'product_sku',
            'source_warehouse_id',
            'original_batch_no',
            'warehouse_batch_no',
            'source_distributor_batch_no',
            'distributor_batch_no',
            'quantity_received',
            'quantity_sold',
            'quantity_transferred_in',
            'quantity_transferred_out',
            'quantity_damaged',
            'quantity_returned',
            'reserved_quantity',
            'available_quantity',
            'expiry_date',
            'stock_status',
            'created_date',
            'updated_date',
        )


class DistributorDemandSerializer(serializers.ModelSerializer):
    distributor_name = serializers.CharField(source='distributor.name', read_only=True)
    distributor_code = serializers.CharField(source='distributor.code', read_only=True)
    region = serializers.CharField(source='distributor.territory.region', read_only=True)
    city = serializers.CharField(source='distributor.territory.city', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)

    class Meta:
        model = DistributorDemand
        fields = (
            'id',
            'distributor_id',
            'distributor_name',
            'distributor_code',
            'region',
            'city',
            'product_id',
            'product_name',
            'product_sku',
            'required_quantity',
            'fulfilled_quantity',
            'remaining_quantity',
            'priority',
            'demand_status',
            'requested_date',
            'required_by_date',
            'created_by_id',
            'updated_by_id',
        )


class DistributorTransferSerializer(serializers.ModelSerializer):
    from_distributor_name = serializers.CharField(source='from_distributor.name', read_only=True)
    from_distributor_code = serializers.CharField(source='from_distributor.code', read_only=True)
    to_distributor_name = serializers.CharField(source='to_distributor.name', read_only=True)
    to_distributor_code = serializers.CharField(source='to_distributor.code', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)

    class Meta:
        model = DistributorTransfer
        fields = (
            'id',
            'from_distributor_id',
            'from_distributor_name',
            'from_distributor_code',
            'to_distributor_id',
            'to_distributor_name',
            'to_distributor_code',
            'demand_id',
            'product_id',
            'product_name',
            'product_sku',
            'source_inventory_id',
            'destination_inventory_id',
            'original_batch_no',
            'source_distributor_batch',
            'destination_distributor_batch',
            'requested_quantity',
            'available_quantity',
            'transfer_quantity',
            'remaining_demand',
            'transfer_status',
            'requested_by_id',
            'approved_by_id',
            'completed_by_id',
            'requested_date',
            'approved_date',
            'completed_date',
            'remarks',
        )


class DistributorTransferLogSerializer(serializers.ModelSerializer):
    from_distributor_code = serializers.CharField(source='from_distributor.code', read_only=True)
    to_distributor_code = serializers.CharField(source='to_distributor.code', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    action_by_name = serializers.CharField(source='action_by.name', read_only=True)

    class Meta:
        model = DistributorTransferLog
        fields = (
            'id',
            'transfer_id',
            'action',
            'from_distributor_id',
            'from_distributor_code',
            'to_distributor_id',
            'to_distributor_code',
            'product_id',
            'product_sku',
            'batch_no',
            'quantity',
            'previous_source_quantity',
            'new_source_quantity',
            'previous_destination_quantity',
            'new_destination_quantity',
            'action_by_id',
            'action_by_name',
            'action_date',
            'remarks',
        )
