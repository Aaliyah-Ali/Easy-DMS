import re
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from dms.models import Distributor, Retailer
from .models import ROLE_PERMISSIONS_MAP, Company, Role, User


PHONE_REGEX = re.compile(r'^[+\d][\d\s()-]*$')
PREFIX_REGEX = re.compile(r'^[A-Za-z0-9_-]+$')
COMPANY_CODE_REGEX = re.compile(r'^CMP-(\d+)$')


def _is_company_code_duplicate_error(exc: IntegrityError) -> bool:
    """Return True strictly when IntegrityError is a duplicate-key conflict on `companies.code`."""
    msg = str(exc or '').lower()
    args = getattr(exc, 'args', ()) or ()
    has_1062 = any(arg == 1062 or str(arg) == '1062' for arg in args)
    if 'companies.code' in msg:
        return True
    if ('duplicate entry' in msg or has_1062 or 'unique' in msg) and 'code' in msg and 'email' not in msg:
        return True
    return False


def _next_company_code_start() -> int:
    max_num = 0
    for existing_code in Company.objects.values_list('code', flat=True):
        m = COMPANY_CODE_REGEX.match(str(existing_code or '').strip())
        if m:
            max_num = max(max_num, int(m.group(1)))
    last_id = Company.objects.order_by('-id').values_list('id', flat=True).first() or 0
    return max(max_num, last_id) + 1


def _validate_and_normalize_role_entity_links(
    role: Role,
    linked_dist,
    linked_ret,
    *,
    role_changed: bool,
    dist_explicitly_set: bool,
    ret_explicitly_set: bool,
):
    """
    Enforce strict role-to-entity association integrity on final combined user state.
    When `role_changed` is True during PATCH, obsolete entity links from the old role
    are automatically cleared unless explicitly supplied in the request (which is rejected).
    """
    role_name = role.name

    if role_name in ('Distributor', 'Salesman'):
        if linked_ret is not None:
            if not role_changed or ret_explicitly_set:
                raise serializers.ValidationError(
                    {'linked_retailer_id': f'{role_name} users cannot be linked to a Retailer.'}
                )
            linked_ret = None
        return linked_dist, linked_ret

    if role_name == 'Retailer':
        if linked_ret is None:
            raise serializers.ValidationError(
                {'linked_retailer_id': 'Retailer users must be linked to a valid Retailer in your company.'}
            )
        if linked_dist is not None and linked_dist.id != linked_ret.distributor_id:
            if role_changed and not dist_explicitly_set:
                linked_dist = None
            else:
                raise serializers.ValidationError(
                    {'linked_distributor_id': "linked_distributor does not match the selected retailer's distributor."}
                )
        return linked_dist, linked_ret

    # Super Admin, Company Manager, Accountant, Delivery Staff must not have distributor or retailer links
    if linked_dist is not None:
        if not role_changed or dist_explicitly_set:
            raise serializers.ValidationError(
                {'linked_distributor_id': f'{role_name} users cannot be linked to a Distributor.'}
            )
        linked_dist = None

    if linked_ret is not None:
        if not role_changed or ret_explicitly_set:
            raise serializers.ValidationError(
                {'linked_retailer_id': f'{role_name} users cannot be linked to a Retailer.'}
            )
        linked_ret = None

    return linked_dist, linked_ret


def validate_phone_number(value: str) -> str:
    cleaned = str(value or '').strip()
    digits = re.sub(r'\D', '', cleaned)
    if not cleaned or not PHONE_REGEX.match(cleaned) or len(digits) < 7 or len(digits) > 15:
        raise serializers.ValidationError('Enter a valid contact number (7-15 digits).')
    return cleaned


class CompanySerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source='name', max_length=200, required=False)

    class Meta:
        model = Company
        fields = (
            'id',
            'name',
            'company_name',
            'code',
            'gst_no',
            'address',
            'phone',
            'invoice_prefix',
            'order_prefix',
            'default_credit_days',
            'status',
        )
        read_only_fields = ('id', 'code', 'status')

    def validate_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Company name cannot be empty.')
        return cleaned

    def validate_company_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Company name cannot be empty.')
        return cleaned

    def validate_phone(self, value):
        raw = str(value or '')
        if raw and not raw.strip():
            raise serializers.ValidationError('Enter a valid contact number (7-15 digits) or leave blank.')
        cleaned = raw.strip()
        if not cleaned:
            return ''
        return validate_phone_number(cleaned)

    def validate_gst_no(self, value):
        return str(value or '').strip().upper()

    def validate_invoice_prefix(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Invoice prefix cannot be empty.')
        if not PREFIX_REGEX.match(cleaned):
            raise serializers.ValidationError('Invoice prefix may only contain letters, digits, hyphens, and underscores.')
        return cleaned

    def validate_order_prefix(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Order prefix cannot be empty.')
        if not PREFIX_REGEX.match(cleaned):
            raise serializers.ValidationError('Order prefix may only contain letters, digits, hyphens, and underscores.')
        return cleaned

    def validate_default_credit_days(self, value):
        if value < 0:
            raise serializers.ValidationError('Default credit days cannot be negative.')
        return value


class RoleSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ('id', 'name', 'permissions')
        read_only_fields = fields


class UserSummarySerializer(serializers.ModelSerializer):
    role = RoleSummarySerializer(read_only=True)
    company = CompanySerializer(read_only=True)
    linked_entity_id = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            'id',
            'company_id',
            'company',
            'name',
            'email',
            'phone',
            'address',
            'business_name',
            'status',
            'role',
            'linked_distributor_id',
            'linked_retailer_id',
            'linked_entity_id',
        )
        read_only_fields = fields

    def get_linked_entity_id(self, obj):
        if obj.linked_retailer_id:
            return obj.linked_retailer_id
        if obj.linked_distributor_id:
            return obj.linked_distributor_id
        return None


class CompanyRegistrationSerializer(serializers.Serializer):
    """
    Atomically register a new independent Company and its initial Super Admin user.
    """

    company_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    business_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    gst_no = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    company_phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    company_address = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20)
    password = serializers.CharField(write_only=True)
    address = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    def validate_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Full name is required.')
        return cleaned

    def validate_email(self, value):
        cleaned = value.strip().lower()
        if User.objects.filter(email=cleaned).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return cleaned

    def validate_phone(self, value):
        return validate_phone_number(value)

    def validate_company_phone(self, value):
        raw = str(value or '')
        if raw and not raw.strip():
            raise serializers.ValidationError('Enter a valid company contact number (7-15 digits) or leave blank.')
        cleaned = raw.strip()
        if not cleaned:
            return ''
        return validate_phone_number(cleaned)

    def validate_password(self, value):
        actor = self.context.get('actor')
        target = self.instance
        if target is not None and actor is not None and target.pk == actor.pk:
            raise serializers.ValidationError(
                'You cannot change your own password here. Use POST /api/auth/change-password/.'
            )
        try:
            validate_password(value, user=target)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs):
        company_name = (attrs.get('company_name') or attrs.get('business_name') or '').strip()
        if not company_name:
            raise serializers.ValidationError({'company_name': 'Company / business name is required.'})
        attrs['resolved_company_name'] = company_name
        return attrs

    def create(self, validated_data):
        with transaction.atomic():
            next_num = _next_company_code_start()
            company = None
            for attempt in range(50):
                candidate_code = f'CMP-{next_num + attempt:03d}'
                try:
                    with transaction.atomic():
                        company = Company.objects.create(
                            name=validated_data['resolved_company_name'],
                            code=candidate_code,
                            gst_no=(validated_data.get('gst_no') or '').strip(),
                            phone=(validated_data.get('company_phone') or validated_data['phone']).strip(),
                            address=(validated_data.get('company_address') or validated_data.get('address') or '').strip() or None,
                            status=Company.Status.ACTIVE,
                        )
                    break
                except IntegrityError as exc:
                    if not _is_company_code_duplicate_error(exc):
                        raise
                    continue

            if company is None:
                raise serializers.ValidationError(
                    {'company_name': 'Could not allocate a unique company code; please retry.'}
                )

            super_admin_role, _ = Role.objects.get_or_create(
                name='Super Admin',
                defaults={'permissions': dict(ROLE_PERMISSIONS_MAP['Super Admin'])},
            )

            user = User.objects.create_user(
                company=company,
                role=super_admin_role,
                name=validated_data['name'],
                email=validated_data['email'],
                phone=validated_data['phone'],
                password=validated_data['password'],
                address=(validated_data.get('address') or '').strip() or None,
                business_name=company.name,
                status=User.Status.ACTIVE,
            )

            from dms.services import push_audit_log

            push_audit_log(
                company,
                user,
                'Company Registered',
                f'{company.code} - {company.name} registered with Super Admin {user.email}',
            )
            return user


class DmsTokenObtainPairSerializer(TokenObtainPairSerializer):
    """
    Email + Argon2 password JWT login serializer with tenant company context.
    """

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token['email'] = user.email
        token['company_id'] = user.company_id
        token['company_name'] = user.company.name if user.company_id else None
        token['role_id'] = user.role_id
        token['role_name'] = user.role.name if user.role_id else None
        return token

    def validate(self, attrs):
        email_key = self.username_field
        if email_key in attrs and isinstance(attrs[email_key], str):
            attrs[email_key] = attrs[email_key].strip().lower()

        data = super().validate(attrs)
        data['user'] = UserSummarySerializer(self.user).data
        return data


class CompanyUserCreateSerializer(serializers.Serializer):
    """Create an operational role account strictly inside the authenticated Super Admin's company."""

    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20)
    password = serializers.CharField(write_only=True)
    role_id = serializers.IntegerField()
    address = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    business_name = serializers.CharField(max_length=200, required=False, allow_blank=True, allow_null=True, default='')
    status = serializers.ChoiceField(choices=User.Status.choices, default=User.Status.ACTIVE)
    linked_distributor_id = serializers.IntegerField(required=False, allow_null=True)
    linked_retailer_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Full name is required.')
        return cleaned

    def validate_email(self, value):
        cleaned = value.strip().lower()
        if User.objects.filter(email=cleaned).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return cleaned

    def validate_phone(self, value):
        return validate_phone_number(value)

    def validate_password(self, value):
        actor = self.context.get('actor')
        target = self.instance
        if target is not None and actor is not None and target.pk == actor.pk:
            raise serializers.ValidationError(
                'You cannot change your own password here. Use POST /api/auth/change-password/.'
            )
        try:
            validate_password(value, user=target)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs):
        company = self.context['company']

        try:
            role = Role.objects.get(pk=attrs['role_id'])
        except Role.DoesNotExist as exc:
            raise serializers.ValidationError({'role_id': 'Selected role does not exist.'}) from exc

        if role.name == 'Super Admin':
            raise serializers.ValidationError(
                {'role_id': 'Choose one of the six operational roles; Super Admin cannot be created here.'}
            )

        linked_dist = None
        linked_ret = None
        dist_id = attrs.get('linked_distributor_id')
        ret_id = attrs.get('linked_retailer_id')

        if dist_id is not None:
            try:
                linked_dist = Distributor.objects.get(pk=dist_id, company_id=company.id)
            except Distributor.DoesNotExist as exc:
                raise serializers.ValidationError(
                    {'linked_distributor_id': 'Distributor does not belong to your company.'}
                ) from exc

        if ret_id is not None:
            try:
                linked_ret = Retailer.objects.get(pk=ret_id, distributor__company_id=company.id)
            except Retailer.DoesNotExist as exc:
                raise serializers.ValidationError(
                    {'linked_retailer_id': 'Retailer does not belong to your company.'}
                ) from exc

        linked_dist, linked_ret = _validate_and_normalize_role_entity_links(
            role,
            linked_dist,
            linked_ret,
            role_changed=False,
            dist_explicitly_set=dist_id is not None,
            ret_explicitly_set=ret_id is not None,
        )

        attrs['role'] = role
        attrs['linked_distributor'] = linked_dist
        attrs['linked_retailer'] = linked_ret
        return attrs

    def create(self, validated_data):
        company = self.context['company']
        return User.objects.create_user(
            company=company,
            role=validated_data['role'],
            name=validated_data['name'],
            email=validated_data['email'],
            phone=validated_data['phone'],
            password=validated_data['password'],
            address=(validated_data.get('address') or '').strip() or None,
            business_name=(validated_data.get('business_name') or '').strip() or company.name,
            status=validated_data.get('status', User.Status.ACTIVE),
            linked_distributor=validated_data.get('linked_distributor'),
            linked_retailer=validated_data.get('linked_retailer'),
        )


class CompanyUserUpdateSerializer(serializers.Serializer):
    """Update a user belonging strictly to the authenticated Super Admin's company."""

    name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(max_length=254, required=False)
    phone = serializers.CharField(max_length=20, required=False)
    password = serializers.CharField(write_only=True, required=False)
    role_id = serializers.IntegerField(required=False)
    address = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    business_name = serializers.CharField(max_length=200, required=False, allow_blank=True, allow_null=True)
    status = serializers.ChoiceField(choices=User.Status.choices, required=False)
    linked_distributor_id = serializers.IntegerField(required=False, allow_null=True)
    linked_retailer_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_phone(self, value):
        return validate_phone_number(value)

    def validate_password(self, value):
        actor = self.context.get('actor')
        target = self.instance
        if target is not None and actor is not None and target.pk == actor.pk:
            raise serializers.ValidationError(
                'You cannot change your own password here. Use POST /api/auth/change-password/.'
            )
        try:
            validate_password(value, user=target)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs):
        actor = self.context['actor']
        target = self.instance
        company_id = actor.company_id

        if 'email' in attrs:
            email = attrs['email'].strip().lower()
            if User.objects.filter(email=email).exclude(pk=target.pk).exists():
                raise serializers.ValidationError({'email': 'Another user already uses this email.'})
            attrs['email'] = email

        if 'name' in attrs:
            cleaned = attrs['name'].strip()
            if not cleaned:
                raise serializers.ValidationError({'name': 'Full name cannot be empty.'})
            attrs['name'] = cleaned

        if 'status' in attrs and target.pk == actor.pk and attrs['status'] != User.Status.ACTIVE:
            raise serializers.ValidationError({'status': 'You cannot deactivate your own Super Admin account.'})

        role = target.role
        role_changed = False
        if 'role_id' in attrs:
            try:
                role = Role.objects.get(pk=attrs['role_id'])
            except Role.DoesNotExist as exc:
                raise serializers.ValidationError({'role_id': 'Selected role does not exist.'}) from exc

            if target.pk == actor.pk and role.name != 'Super Admin':
                raise serializers.ValidationError({'role_id': 'You cannot remove your own Super Admin role.'})
            if target.pk != actor.pk and role.name == 'Super Admin':
                raise serializers.ValidationError({'role_id': 'Only operational roles can be assigned to other users.'})
            role_changed = role.id != target.role_id
            attrs['role'] = role

        dist_explicitly_set = 'linked_distributor_id' in attrs and attrs['linked_distributor_id'] is not None
        ret_explicitly_set = 'linked_retailer_id' in attrs and attrs['linked_retailer_id'] is not None

        if 'linked_distributor_id' in attrs:
            dist_id = attrs['linked_distributor_id']
            if dist_id is None:
                final_dist = None
            else:
                try:
                    final_dist = Distributor.objects.get(pk=dist_id, company_id=company_id)
                except Distributor.DoesNotExist as exc:
                    raise serializers.ValidationError(
                        {'linked_distributor_id': 'Distributor does not belong to your company.'}
                    ) from exc
        else:
            final_dist = target.linked_distributor

        if 'linked_retailer_id' in attrs:
            ret_id = attrs['linked_retailer_id']
            if ret_id is None:
                final_ret = None
            else:
                try:
                    final_ret = Retailer.objects.get(pk=ret_id, distributor__company_id=company_id)
                except Retailer.DoesNotExist as exc:
                    raise serializers.ValidationError(
                        {'linked_retailer_id': 'Retailer does not belong to your company.'}
                    ) from exc
        else:
            final_ret = target.linked_retailer

        normalized_dist, normalized_ret = _validate_and_normalize_role_entity_links(
            role,
            final_dist,
            final_ret,
            role_changed=role_changed,
            dist_explicitly_set=dist_explicitly_set,
            ret_explicitly_set=ret_explicitly_set,
        )
        attrs['linked_distributor'] = normalized_dist
        attrs['linked_retailer'] = normalized_ret
        return attrs

    def update(self, instance, validated_data):
        for field in ('name', 'email', 'phone', 'address', 'business_name', 'status', 'role', 'linked_distributor', 'linked_retailer'):
            if field in validated_data:
                setattr(instance, field, validated_data[field])
        if 'password' in validated_data:
            instance.set_password(validated_data['password'])
        instance.save()
        return instance


class ChangePasswordSerializer(serializers.Serializer):
    """Validate current password and new password for an authenticated user."""

    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = self.context['user']
        current = attrs.get('current_password') or ''
        new_pwd = attrs.get('new_password') or ''

        if not user.check_password(current):
            raise serializers.ValidationError({'current_password': 'Current password is incorrect.'})
        if new_pwd == current:
            raise serializers.ValidationError({'new_password': 'New password must be different from your current password.'})

        validate_password(new_pwd, user=user)
        return attrs


class ForgotPasswordRequestSerializer(serializers.Serializer):
    """Validate email input for stateless password reset request."""

    email = serializers.EmailField(max_length=254)

    def validate_email(self, value):
        return value.strip().lower()


class ResetPasswordConfirmSerializer(serializers.Serializer):
    """Validate uidb64, stateless reset token, and replacement Argon2 password."""

    uidb64 = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        try:
            uid_str = force_str(urlsafe_base64_decode(attrs['uidb64']))
            user_id = int(uid_str)
            user = User.objects.select_related('company', 'role').get(pk=user_id)
        except Exception as exc:
            raise serializers.ValidationError({'token': 'Invalid or expired password reset link.'}) from exc

        if not user.is_active or not default_token_generator.check_token(user, attrs['token']):
            raise serializers.ValidationError({'token': 'Invalid or expired password reset link.'})

        validate_password(attrs['new_password'], user=user)
        attrs['user'] = user
        return attrs
