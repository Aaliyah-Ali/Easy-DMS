from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.db import models


# Predefined application role names from the DMS RBAC specification.
# Stored here as a reference constant only; rows are seeded via `seed_roles`.
PREDEFINED_ROLES = (
    'Super Admin',
    'Company Manager',
    'Distributor',
    'Salesman',
    'Retailer',
    'Accountant',
    'Delivery Staff',
)

# Shared single source of truth for approved RBAC permissions across `seed_roles`,
# company registration, and CLI `create_superuser()` (matches frontend/src/config/rbac.ts).
ROLE_PERMISSIONS_MAP = {
    'Super Admin': {
        'users:manage': True,
        'roles:view': True,
        'distributors:view': True,
        'distributors:approve': True,
        'products:view': True,
        'products:manage': True,
        'reports:view': True,
        'settings:manage': True,
    },
    'Company Manager': {
        'distributors:view': True,
        'distributors:approve': True,
        'products:view': True,
        'products:manage': True,
        'orders:primary_approve': True,
        'schemes:view': True,
        'schemes:manage': True,
        'claims:approve': True,
        'reports:view': True,
    },
    'Distributor': {
        'products:view': True,
        'retailers:view': True,
        'retailers:manage': True,
        'orders:primary_create': True,
        'orders:secondary_manage': True,
        'stock:view': True,
        'stock:manage': True,
        'invoices:view': True,
        'invoices:create': True,
        'payments:record': True,
        'schemes:view': True,
        'claims:create': True,
        'credit_notes:view': True,
        'dispatches:view': True,
    },
    'Salesman': {
        'products:view': True,
        'retailers:view': True,
        'retailers:manage': True,
        'orders:secondary_create': True,
        'invoices:view': True,
        'payments:record': True,
        'schemes:view': True,
    },
    'Retailer': {
        'products:view': True,
        'orders:secondary_create': True,
        'invoices:view': True,
        'schemes:view': True,
    },
    'Accountant': {
        'invoices:view': True,
        'payments:record': True,
        'credit_notes:view': True,
        'reports:view': True,
    },
    'Delivery Staff': {
        'dispatches:view': True,
        'dispatches:update': True,
    },
}


class Company(models.Model):
    """
    Independent tenant company (`companies`).
    Each company registers its own first Super Admin and maintains isolated
    users, masters, inventory, orders, invoices, payments, claims, and transfers.
    """

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=200)
    code = models.CharField(max_length=40, unique=True)
    gst_no = models.CharField(max_length=30, blank=True, default='')
    address = models.TextField(blank=True, null=True)
    phone = models.CharField(max_length=20, blank=True, default='')
    invoice_prefix = models.CharField(max_length=20, default='INV')
    order_prefix = models.CharField(max_length=20, default='ORD')
    default_credit_days = models.PositiveIntegerField(default=30)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )

    class Meta:
        db_table = 'companies'
        ordering = ['id']
        verbose_name = 'Company'
        verbose_name_plural = 'Companies'

    def __str__(self):
        return f'{self.name} ({self.code})'


class Role(models.Model):
    """
    Global DMS Role master table (`roles`).

    - Uses `AutoField` (`INT` auto-increment PK) instead of `BIGINT` to match
      the ER diagram (`roles.id` INT).
    - Uses `JSONField(default=dict)` for `permissions`.
    """

    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=100, unique=True)
    permissions = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'roles'
        ordering = ['id']
        verbose_name = 'Role'
        verbose_name_plural = 'Roles'

    def __str__(self):
        return self.name


class UserManager(BaseUserManager):
    """Custom manager for email-based multi-company authentication on `User`."""

    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email or not str(email).strip():
            raise ValueError('An email address is required.')

        normalized_email = self.normalize_email(str(email).strip()).lower()

        name = str(extra_fields.get('name', '')).strip()
        if not name:
            raise ValueError('A user name is required.')
        extra_fields['name'] = name

        phone = str(extra_fields.get('phone', '')).strip()
        if not phone:
            raise ValueError('A phone number is required.')
        extra_fields['phone'] = phone

        if not extra_fields.get('company') and not extra_fields.get('company_id'):
            raise ValueError('A company must be assigned to the user.')

        if not extra_fields.get('role') and not extra_fields.get('role_id'):
            raise ValueError('A role must be assigned to the user.')

        # `is_staff` and `is_active` are derived properties rather than DB columns.
        extra_fields.pop('is_staff', None)
        extra_fields.pop('is_active', None)

        status = extra_fields.setdefault('status', self.model.Status.ACTIVE)
        valid_statuses = {choice for choice, _ in self.model.Status.choices}
        if status not in valid_statuses:
            raise ValueError(
                f"Invalid status '{status}'. Allowed values: {', '.join(sorted(valid_statuses))}."
            )

        user = self.model(email=normalized_email, **extra_fields)
        if password is not None:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        if not password:
            raise ValueError('Superusers must have a password.')

        if extra_fields.pop('is_staff', True) is not True:
            raise ValueError('Superuser must have is_staff=True.')

        extra_fields['status'] = self.model.Status.ACTIVE

        if not extra_fields.get('company') and not extra_fields.get('company_id'):
            default_company, _ = Company.objects.get_or_create(
                code='DEFAULT',
                defaults={'name': 'Default DMS Company'},
            )
            extra_fields['company'] = default_company

        if not extra_fields.get('role') and not extra_fields.get('role_id'):
            super_admin_role, _ = Role.objects.get_or_create(
                name='Super Admin',
                defaults={'permissions': dict(ROLE_PERMISSIONS_MAP['Super Admin'])},
            )
            extra_fields['role'] = super_admin_role

        return self.create_user(email=email, password=password, **extra_fields)


class User(AbstractBaseUser):
    """
    Custom multi-company DMS User model (`users`) authenticating via `email`
    and Argon2 password hashing.

    Schema alignment notes:
    - Inherits only `AbstractBaseUser` (no `PermissionsMixin`) and disables
      `last_login` (`last_login = None`).
    - Scoped to a `Company` via `company_id` (`FK -> companies.id`, PROTECT).
    - `email` remains globally unique so login unambiguously resolves both the
      user and their tenant `company_id`.
    - `password` is mapped to `password_hash VARCHAR(255)`.
    """

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    id = models.AutoField(primary_key=True)
    company = models.ForeignKey(
        Company,
        on_delete=models.PROTECT,
        db_column='company_id',
        related_name='users',
    )
    role = models.ForeignKey(
        Role,
        on_delete=models.PROTECT,
        db_column='role_id',
        related_name='users',
    )
    linked_distributor = models.ForeignKey(
        'dms.Distributor',
        on_delete=models.SET_NULL,
        db_column='linked_distributor_id',
        related_name='linked_users',
        null=True,
        blank=True,
    )
    linked_retailer = models.ForeignKey(
        'dms.Retailer',
        on_delete=models.SET_NULL,
        db_column='linked_retailer_id',
        related_name='linked_users',
        null=True,
        blank=True,
    )
    name = models.CharField(max_length=150)
    email = models.EmailField(max_length=254, unique=True)
    password = models.CharField('password', max_length=255, db_column='password_hash')
    last_login = None
    phone = models.CharField(max_length=20)
    address = models.TextField(blank=True, null=True)
    business_name = models.CharField(max_length=200, blank=True, null=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )

    objects = UserManager()

    USERNAME_FIELD = 'email'
    EMAIL_FIELD = 'email'
    REQUIRED_FIELDS = ['name', 'phone']

    class Meta:
        db_table = 'users'
        ordering = ['id']
        verbose_name = 'User'
        verbose_name_plural = 'Users'

    @property
    def is_active(self):
        if self.status != self.Status.ACTIVE:
            return False
        try:
            return self.company.status == Company.Status.ACTIVE
        except Company.DoesNotExist:
            return False

    @property
    def is_staff(self):
        if not self.is_active:
            return False
        try:
            return self.role.name == 'Super Admin'
        except Role.DoesNotExist:
            return False

    def has_perm(self, perm, obj=None):
        return bool(self.is_staff)

    def has_module_perms(self, app_label):
        return bool(self.is_staff)

    def get_full_name(self):
        return self.name

    def get_short_name(self):
        return self.name

    def __str__(self):
        return f'{self.name} ({self.email})'
