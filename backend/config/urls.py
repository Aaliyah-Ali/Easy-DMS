from django.db import connection
from django.http import JsonResponse
from django.urls import include, path


def health_check(request):
    """Lightweight liveness/readiness endpoint for cloud hosts (Render/Railway/Docker)."""
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
        return JsonResponse({'status': 'ok', 'database': 'connected'}, status=200)
    except Exception:
        return JsonResponse({'status': 'error', 'database': 'unavailable'}, status=503)


urlpatterns = [
    path('api/health/', health_check, name='api-health'),
    path('api/auth/', include('accounts.urls')),
    path('api/dms/', include('dms.urls')),
]
