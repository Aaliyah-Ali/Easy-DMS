import logging
from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from dms.models import AuditLog, Distributor, Product, Territory
from dms.serializers import AuditLogSerializer
from dms.services import push_audit_log
from .models import Role, User
from .permissions import HasDmsRolePermission, IsActiveDmsUser
from .serializers import (
    ChangePasswordSerializer,
    CompanyRegistrationSerializer,
    CompanySerializer,
    CompanyUserCreateSerializer,
    CompanyUserUpdateSerializer,
    DmsTokenObtainPairSerializer,
    ForgotPasswordRequestSerializer,
    ResetPasswordConfirmSerializer,
    RoleSummarySerializer,
    UserSummarySerializer,
)

logger = logging.getLogger(__name__)


def _set_refresh_cookie(response: Response, refresh_token: str) -> Response:
    """Attach the refresh token as an HttpOnly cookie so browser JS never reads or stores it."""
    response.set_cookie(
        key=settings.JWT_REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=settings.JWT_REFRESH_COOKIE_MAX_AGE,
        path=settings.JWT_REFRESH_COOKIE_PATH,
        secure=settings.JWT_REFRESH_COOKIE_SECURE,
        httponly=True,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
    )
    return response


def _clear_refresh_cookie(response: Response) -> Response:
    response.delete_cookie(
        key=settings.JWT_REFRESH_COOKIE_NAME,
        path=settings.JWT_REFRESH_COOKIE_PATH,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
    )
    return response


class CompanyRegisterView(APIView):
    """
    Public endpoint to register a new independent Company together with
    its first active Super Admin account in one atomic transaction.
    """

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'auth_register'

    def post(self, request):
        serializer = CompanyRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        refresh = DmsTokenObtainPairSerializer.get_token(user)
        refresh_str = str(refresh)
        response = Response(
            {
                'access': str(refresh.access_token),
                'refresh': refresh_str,
                'user': UserSummarySerializer(user).data,
                'company': CompanySerializer(user.company).data,
            },
            status=status.HTTP_201_CREATED,
        )
        return _set_refresh_cookie(response, refresh_str)


class DmsLoginView(TokenObtainPairView):
    """Authenticate an active DMS user via email + Argon2 password and issue JWT pair."""

    permission_classes = (AllowAny,)
    serializer_class = DmsTokenObtainPairSerializer
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'auth_login'

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except (AuthenticationFailed, ValidationError):
            submitted_email = str(request.data.get('email') or '').strip().lower()
            if submitted_email:
                existing_user = (
                    User.objects.select_related('company', 'role')
                    .filter(email=submitted_email)
                    .first()
                )
                if existing_user is not None and existing_user.company_id:
                    try:
                        push_audit_log(
                            existing_user.company,
                            existing_user,
                            'User Login Failed',
                            f'Failed sign-in attempt for {existing_user.email}',
                        )
                    except Exception:
                        logger.exception(
                            'Failed to record failed-login audit event for user_id=%s',
                            existing_user.id,
                        )
            raise

        user = serializer.user
        try:
            push_audit_log(
                user.company,
                user,
                'User Login',
                f'{user.email} ({user.role.name}) signed in',
            )
        except Exception:
            logger.exception(
                'Failed to record login audit event for user_id=%s',
                getattr(user, 'id', None),
            )
        response = Response(serializer.validated_data, status=status.HTTP_200_OK)
        refresh_token = serializer.validated_data.get('refresh')
        if refresh_token:
            _set_refresh_cookie(response, refresh_token)
        return response


class DmsTokenRefreshView(TokenRefreshView):
    """Issue a new JWT access token from request body OR HttpOnly refresh cookie."""

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'auth_refresh'

    def post(self, request, *args, **kwargs):
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data or {})
        if not data.get('refresh'):
            cookie_token = request.COOKIES.get(settings.JWT_REFRESH_COOKIE_NAME)
            if not cookie_token:
                return Response(
                    {'detail': 'Refresh token missing.'},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            data['refresh'] = cookie_token

        serializer = self.get_serializer(data=data)
        try:
            serializer.is_valid(raise_exception=True)
        except Exception as exc:
            if isinstance(exc, ValidationError):
                raise
            detail = getattr(exc, 'detail', 'Invalid or expired refresh token.')
            if isinstance(detail, dict):
                detail = detail.get('detail', 'Invalid or expired refresh token.')
            resp = Response({'detail': str(detail)}, status=status.HTTP_401_UNAUTHORIZED)
            return _clear_refresh_cookie(resp)

        response = Response(serializer.validated_data, status=status.HTTP_200_OK)
        if serializer.validated_data.get('refresh'):
            _set_refresh_cookie(response, serializer.validated_data['refresh'])
        return response


class DmsLogoutView(APIView):
    """
    Logout acknowledgment with User Logout audit logging and HttpOnly cookie clearing.
    Browser clears in-memory access token; HttpOnly refresh cookie is invalidated here.
    """

    permission_classes = (IsAuthenticated, IsActiveDmsUser)

    def post(self, request):
        user = request.user
        try:
            push_audit_log(
                user.company,
                user,
                'User Logout',
                f'{user.email} ({user.role.name}) signed out',
            )
        except Exception:
            logger.exception(
                'Failed to record logout audit event for user_id=%s',
                getattr(user, 'id', None),
            )
        response = Response(
            {'detail': 'Logged out successfully.'},
            status=status.HTTP_200_OK,
        )
        return _clear_refresh_cookie(response)


class ChangePasswordView(APIView):
    """Allow any authenticated active DMS user to change their own password atomically."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser)

    def post(self, request):
        with transaction.atomic():
            serializer = ChangePasswordSerializer(data=request.data, context={'user': request.user})
            serializer.is_valid(raise_exception=True)
            request.user.set_password(serializer.validated_data['new_password'])
            request.user.save(update_fields=['password'])
            push_audit_log(
                request.user.company,
                request.user,
                'Password Changed',
                f'{request.user.email} changed their password',
            )
        return Response({'detail': 'Password changed successfully.'}, status=status.HTTP_200_OK)


class ForgotPasswordView(APIView):
    """
    Stateless forgot-password endpoint using Django `default_token_generator` and `uidb64`.
    Always returns a generic 200 response to avoid email enumeration and never exposes tokens.
    """

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'auth_forgot_password'

    def post(self, request):
        serializer = ForgotPasswordRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email']

        user = User.objects.select_related('company', 'role').filter(email=email).first()
        if user is not None and user.is_active and user.company_id:
            try:
                uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
                token = default_token_generator.make_token(user)
                base_url = getattr(settings, 'FRONTEND_RESET_PASSWORD_URL', 'http://localhost:5173/reset-password')
                query = urlencode({'uid': uidb64, 'token': token})
                reset_link = f'{base_url}?{query}'
                send_mail(
                    subject='Easy DMS Password Reset Instructions',
                    message=(
                        f'Hello {user.name},\n\n'
                        f'Use the link below within {getattr(settings, "PASSWORD_RESET_TIMEOUT", 900) // 60} minutes '
                        f'to reset your Easy DMS password:\n{reset_link}\n\n'
                        'If you did not request this, you can safely ignore this email.'
                    ),
                    from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@easydms.local'),
                    recipient_list=[user.email],
                    fail_silently=False,
                )
                push_audit_log(
                    user.company,
                    user,
                    'Password Reset Requested',
                    f'Password reset instructions sent for {user.email}',
                )
            except Exception:
                logger.exception('Failed to process password reset request for user_id=%s', user.id)

        return Response(
            {'detail': 'If an active account with that email exists, password reset instructions have been sent.'},
            status=status.HTTP_200_OK,
        )


class ResetPasswordConfirmView(APIView):
    """Confirm stateless uidb64 + token reset and atomically set the new Argon2 password."""

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'auth_forgot_password'

    def post(self, request):
        with transaction.atomic():
            serializer = ResetPasswordConfirmSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            user = serializer.validated_data['user']
            user.set_password(serializer.validated_data['new_password'])
            user.save(update_fields=['password'])
            push_audit_log(
                user.company,
                user,
                'Password Reset Completed',
                f'{user.email} completed password reset',
            )
        return Response({'detail': 'Password has been reset successfully.'}, status=status.HTTP_200_OK)


class SuperAdminDashboardSummaryView(APIView):
    """Company-scoped Super Admin dashboard summary built strictly from existing tables/fields."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'users:manage'

    def get(self, request):
        cid = request.user.company_id

        roles = list(Role.objects.all().order_by('id'))
        user_counts_raw = (
            User.objects.filter(company_id=cid)
            .values('role_id', 'status')
            .annotate(count=Count('id'))
        )
        role_stats_map = {
            r.id: {'role_id': r.id, 'role_name': r.name, 'total': 0, 'active': 0, 'inactive': 0}
            for r in roles
        }
        users_total = 0
        users_active = 0
        users_inactive = 0
        for row in user_counts_raw:
            cnt = row['count']
            users_total += cnt
            entry = role_stats_map.get(row['role_id'])
            if row['status'] == User.Status.ACTIVE:
                users_active += cnt
                if entry is not None:
                    entry['active'] += cnt
            else:
                users_inactive += cnt
                if entry is not None:
                    entry['inactive'] += cnt
            if entry is not None:
                entry['total'] += cnt

        dist_counts = {s: 0 for s, _ in Distributor.Status.choices}
        for row in Distributor.objects.filter(company_id=cid).values('status').annotate(count=Count('id')):
            dist_counts[row['status']] = row['count']

        prod_counts = {s: 0 for s, _ in Product.Status.choices}
        for row in Product.objects.filter(company_id=cid).values('status').annotate(count=Count('id')):
            prod_counts[row['status']] = row['count']

        recent_logs = AuditLog.objects.filter(company_id=cid).order_by('-id')[:10]

        return Response(
            {
                'company': CompanySerializer(request.user.company).data,
                'users': {
                    'total': users_total,
                    'active': users_active,
                    'inactive': users_inactive,
                    'by_role': list(role_stats_map.values()),
                },
                'distributors': {
                    'total': sum(dist_counts.values()),
                    'active': dist_counts.get(Distributor.Status.ACTIVE, 0),
                    'pending': dist_counts.get(Distributor.Status.PENDING, 0),
                    'suspended': dist_counts.get(Distributor.Status.SUSPENDED, 0),
                    'blocked': dist_counts.get(Distributor.Status.BLOCKED, 0),
                },
                'territories_total': Territory.objects.filter(company_id=cid).count(),
                'products': {
                    'total': sum(prod_counts.values()),
                    'active': prod_counts.get(Product.Status.ACTIVE, 0),
                    'inactive': prod_counts.get(Product.Status.INACTIVE, 0),
                },
                'recent_audit_logs': AuditLogSerializer(recent_logs, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class DmsMeView(APIView):
    """Return the authenticated active user's profile, company, and `roles.permissions`."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser)

    def get(self, request):
        return Response(UserSummarySerializer(request.user).data, status=status.HTTP_200_OK)


class CompanyProfileView(APIView):
    """Read or update settings strictly for the authenticated user's own company."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permissions_by_method = {
        'GET': None,
        'PATCH': 'settings:manage',
    }

    def get(self, request):
        return Response(CompanySerializer(request.user.company).data, status=status.HTTP_200_OK)

    def patch(self, request):
        with transaction.atomic():
            company = request.user.company
            before = {
                'name': company.name,
                'gst_no': company.gst_no,
                'address': company.address,
                'phone': company.phone,
                'invoice_prefix': company.invoice_prefix,
                'order_prefix': company.order_prefix,
                'default_credit_days': company.default_credit_days,
            }
            serializer = CompanySerializer(company, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()

            changed_fields = [
                field for field, old_val in before.items() if getattr(updated, field) != old_val
            ]
            if changed_fields:
                push_audit_log(
                    updated,
                    request.user,
                    'Company Settings Updated',
                    f"{updated.code} updated fields: {', '.join(changed_fields)}",
                )
        return Response(serializer.data, status=status.HTTP_200_OK)


class RoleListView(APIView):
    """Return the 7 global DMS roles and their `permissions` JSON."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = ('roles:view', 'users:manage')

    def get(self, request):
        roles = Role.objects.all().order_by('id')
        return Response(RoleSummarySerializer(roles, many=True).data, status=status.HTTP_200_OK)


class CompanyUserListCreateView(APIView):
    """List or create users belonging strictly to the authenticated user's company."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'users:manage'

    def get(self, request):
        qs = (
            User.objects.filter(company_id=request.user.company_id)
            .select_related('role', 'company', 'linked_distributor', 'linked_retailer')
            .order_by('id')
        )
        role_id = request.query_params.get('role_id')
        if role_id is not None and role_id != '':
            try:
                parsed_role_id = int(str(role_id).strip())
            except (TypeError, ValueError) as exc:
                raise ValidationError({'role_id': 'Enter a valid positive integer for role_id.'}) from exc
            if parsed_role_id <= 0:
                raise ValidationError({'role_id': 'Enter a valid positive integer for role_id.'})
            qs = qs.filter(role_id=parsed_role_id)
        return Response(UserSummarySerializer(qs, many=True).data, status=status.HTTP_200_OK)

    def post(self, request):
        with transaction.atomic():
            serializer = CompanyUserCreateSerializer(
                data=request.data,
                context={'company': request.user.company},
            )
            serializer.is_valid(raise_exception=True)
            user = serializer.save()
            push_audit_log(
                request.user.company,
                request.user,
                'User Created',
                f'{user.name} ({user.role.name}) [{user.email}]',
            )
        return Response(UserSummarySerializer(user).data, status=status.HTTP_201_CREATED)


class CompanyUserDetailView(APIView):
    """Retrieve or update a single user strictly inside the authenticated user's company."""

    permission_classes = (IsAuthenticated, IsActiveDmsUser, HasDmsRolePermission)
    required_permission = 'users:manage'

    def _get_company_user(self, request, pk):
        return get_object_or_404(
            User.objects.select_related('role', 'company', 'linked_distributor', 'linked_retailer'),
            pk=pk,
            company_id=request.user.company_id,
        )

    def get(self, request, pk):
        user = self._get_company_user(request, pk)
        return Response(UserSummarySerializer(user).data, status=status.HTTP_200_OK)

    def patch(self, request, pk):
        with transaction.atomic():
            target = self._get_company_user(request, pk)
            before = {
                'name': target.name,
                'email': target.email,
                'phone': target.phone,
                'address': target.address,
                'business_name': target.business_name,
            }
            old_status = target.status
            old_role_id = target.role_id
            old_role_name = target.role.name if target.role_id else ''
            old_dist_id = target.linked_distributor_id
            old_ret_id = target.linked_retailer_id

            serializer = CompanyUserUpdateSerializer(
                target,
                data=request.data,
                partial=True,
                context={'actor': request.user},
            )
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()

            if updated.status != old_status:
                status_action = (
                    'User Activated' if updated.status == User.Status.ACTIVE else 'User Deactivated'
                )
                push_audit_log(
                    request.user.company,
                    request.user,
                    status_action,
                    f'{updated.name} [{updated.email}] status -> {updated.status}',
                )

            if updated.role_id != old_role_id:
                push_audit_log(
                    request.user.company,
                    request.user,
                    'User Role Changed',
                    f'{updated.name} [{updated.email}] role {old_role_name} -> {updated.role.name}',
                )

            changed_fields = [
                field for field, old_val in before.items() if getattr(updated, field) != old_val
            ]
            if 'password' in serializer.validated_data:
                changed_fields.append('password')
            if 'linked_distributor_id' in serializer.validated_data and updated.linked_distributor_id != old_dist_id:
                changed_fields.append('linked_distributor')
            if 'linked_retailer_id' in serializer.validated_data and updated.linked_retailer_id != old_ret_id:
                changed_fields.append('linked_retailer')

            if changed_fields:
                push_audit_log(
                    request.user.company,
                    request.user,
                    'User Updated',
                    f"{updated.name} [{updated.email}] updated fields: {', '.join(changed_fields)}",
                )
        return Response(UserSummarySerializer(updated).data, status=status.HTTP_200_OK)
