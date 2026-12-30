from rest_framework.permissions import BasePermission


def role_has_permission(role, permission_key: str) -> bool:
    """
    Evaluate a DMS permission strictly against `roles.permissions` JSON object
    without Django Groups, django.contrib.auth.Permission, or any role-name
    wildcard shortcut.
    """
    if role is None or not permission_key or not isinstance(permission_key, str):
        return False

    perms = role.permissions
    if not isinstance(perms, dict):
        return False

    return perms.get(permission_key) is True


class IsActiveDmsUser(BasePermission):
    """Allow access only to authenticated active users belonging to an active company."""

    message = 'Account or company is inactive, or user is unauthenticated.'

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and getattr(user, 'company_id', None) is not None
        )


class IsSuperAdminRole(BasePermission):
    """Allow access only to active users assigned the `Super Admin` role."""

    message = 'Super Admin role is required.'

    def has_permission(self, request, view):
        user = request.user
        if not (
            user
            and user.is_authenticated
            and user.is_active
            and getattr(user, 'company_id', None) is not None
        ):
            return False
        return bool(getattr(user, 'role', None) and user.role.name == 'Super Admin')


class HasDmsRolePermission(BasePermission):
    """
    Check `view.required_permission` against the authenticated user's `roles.permissions`.
    Also supports method-level mapping `required_permissions_by_method = {'GET': ..., 'POST': ...}`.
    """

    message = 'You do not have permission to perform this action.'

    def has_permission(self, request, view):
        user = request.user
        if not (
            user
            and user.is_authenticated
            and user.is_active
            and getattr(user, 'company_id', None) is not None
        ):
            return False

        by_method = getattr(view, 'required_permissions_by_method', None)
        if isinstance(by_method, dict) and request.method in by_method:
            required = by_method[request.method]
        else:
            required = getattr(view, 'required_permission', None)

        if not required:
            return True

        role = getattr(user, 'role', None)
        if isinstance(required, (list, tuple, set)):
            return any(role_has_permission(role, perm) for perm in required)
        return role_has_permission(role, required)
