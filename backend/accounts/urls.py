from django.urls import path

from .views import (
    ChangePasswordView,
    CompanyProfileView,
    CompanyRegisterView,
    CompanyUserDetailView,
    CompanyUserListCreateView,
    DmsLoginView,
    DmsLogoutView,
    DmsMeView,
    DmsTokenRefreshView,
    ForgotPasswordView,
    ResetPasswordConfirmView,
    RoleListView,
    SuperAdminDashboardSummaryView,
)

urlpatterns = [
    path('register-company/', CompanyRegisterView.as_view(), name='dms-register-company'),
    path('login/', DmsLoginView.as_view(), name='dms-login'),
    path('refresh/', DmsTokenRefreshView.as_view(), name='dms-token-refresh'),
    path('logout/', DmsLogoutView.as_view(), name='dms-logout'),
    path('change-password/', ChangePasswordView.as_view(), name='dms-change-password'),
    path('forgot-password/', ForgotPasswordView.as_view(), name='dms-forgot-password'),
    path('reset-password-confirm/', ResetPasswordConfirmView.as_view(), name='dms-reset-password-confirm'),
    path('me/', DmsMeView.as_view(), name='dms-me'),
    path('company/', CompanyProfileView.as_view(), name='dms-company-profile'),
    path('dashboard-summary/', SuperAdminDashboardSummaryView.as_view(), name='dms-super-admin-dashboard-summary'),
    path('roles/', RoleListView.as_view(), name='dms-roles'),
    path('users/', CompanyUserListCreateView.as_view(), name='dms-users'),
    path('users/<int:pk>/', CompanyUserDetailView.as_view(), name='dms-user-detail'),
]
