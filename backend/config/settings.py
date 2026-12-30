"""
Django settings for Easy DMS backend API.

Supports:
- Supabase / Cloud PostgreSQL via `DATABASE_URL` (preferred for production)
- MySQL via `DMS_DB_ENGINE=mysql` + `DMS_DB_*`
- SQLite strictly for local unit tests / explicit dev fallback (`DJANGO_USE_SQLITE=True`)
"""

import os
import sys
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Load local backend/.env if present (without requiring extra dependencies)
_ENV_FILE = BASE_DIR / '.env'
if _ENV_FILE.exists():
    for _raw_line in _ENV_FILE.read_text(encoding='utf-8').splitlines():
        _line = _raw_line.strip()
        if not _line or _line.startswith('#') or '=' not in _line:
            continue
        _key, _val = _line.split('=', 1)
        os.environ.setdefault(_key.strip(), _val.strip().strip('"').strip("'"))


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ('1', 'true', 'yes', 'on')


# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = _env_bool('DJANGO_DEBUG', True)

_DEV_INSECURE_SECRET = 'django-insecure-easy-dms-dev-secret-change-in-production'
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY') or (_DEV_INSECURE_SECRET if DEBUG else '')

_raw_allowed_hosts = os.environ.get('DJANGO_ALLOWED_HOSTS', '')
ALLOWED_HOSTS = [h.strip() for h in _raw_allowed_hosts.split(',') if h.strip()] or (
    ['localhost', '127.0.0.1'] if DEBUG else []
)


# Application definition

INSTALLED_APPS = [
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.staticfiles',
    'corsheaders',
    'rest_framework',
    'accounts',
    'dms',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'


# Database configuration
# Priority:
# 1) Explicit `DATABASE_URL` (Supabase PostgreSQL / cloud Postgres / MySQL URI)
# 2) `DJANGO_USE_SQLITE=True` or automated `manage.py test` when no DB URL is set
# 3) Explicit MySQL `DMS_DB_*` variables (legacy local MySQL compatibility)

_DATABASE_URL = os.environ.get('DATABASE_URL', '').strip()
_RUNNING_TESTS = 'test' in sys.argv
_USE_SQLITE = _env_bool('DJANGO_USE_SQLITE', False) or (
    _RUNNING_TESTS and not _DATABASE_URL and not os.environ.get('DMS_DB_PASSWORD', '').strip()
)

if _DATABASE_URL:
    _parsed_db = urlparse(_DATABASE_URL)
    _is_supabase_pooler = _parsed_db.port == 6543 or 'pooler.supabase.com' in (_parsed_db.hostname or '')
    _require_ssl = (
        'sslmode=require' in _DATABASE_URL
        or 'supabase.' in (_parsed_db.hostname or '')
        or (not DEBUG and _parsed_db.hostname not in ('localhost', '127.0.0.1'))
    )
    _db_config = dj_database_url.parse(
        _DATABASE_URL,
        conn_max_age=0 if _is_supabase_pooler else 600,
        conn_health_checks=not _is_supabase_pooler,
        ssl_require=_require_ssl,
    )
    if _is_supabase_pooler and _db_config.get('ENGINE') == 'django.db.backends.postgresql':
        _db_config['DISABLE_SERVER_SIDE_CURSORS'] = True
    DATABASES = {'default': _db_config}
elif _USE_SQLITE:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': os.environ.get('DMS_DB_ENGINE', 'django.db.backends.mysql'),
            'NAME': os.environ.get('DMS_DB_NAME', 'dms_db'),
            'USER': os.environ.get('DMS_DB_USER', 'root'),
            'PASSWORD': os.environ.get('DMS_DB_PASSWORD', ''),
            'HOST': os.environ.get('DMS_DB_HOST', 'localhost'),
            'PORT': os.environ.get('DMS_DB_PORT', '3306'),
        }
    }


# Password validation

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]


# Internationalization

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True


# Static files (served cleanly by WhiteNoise in production)

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'


# Email (console backend locally, environment-configured SMTP in production)

_MAIL_BACKEND = os.environ.get(
    'DJANGO_MAIL_BACKEND',
    'django.core.mail.backends.console.EmailBackend',
).strip()

if _MAIL_BACKEND == 'django.core.mail.backends.smtp.EmailBackend':
    MAILERS = {
        'default': {
            'BACKEND': _MAIL_BACKEND,
            'HOST': os.environ.get('DJANGO_EMAIL_HOST', 'localhost'),
            'PORT': int(os.environ.get('DJANGO_EMAIL_PORT', '587')),
            'USER': os.environ.get('DJANGO_EMAIL_HOST_USER', ''),
            'PASSWORD': os.environ.get('DJANGO_EMAIL_HOST_PASSWORD', ''),
            'USE_TLS': _env_bool('DJANGO_EMAIL_USE_TLS', True),
        },
    }
else:
    MAILERS = {
        'default': {
            'BACKEND': _MAIL_BACKEND,
        },
    }

DEFAULT_FROM_EMAIL = os.environ.get('DJANGO_DEFAULT_FROM_EMAIL', 'noreply@easydms.local')
PASSWORD_RESET_TIMEOUT = 900
FRONTEND_RESET_PASSWORD_URL = os.environ.get(
    'DJANGO_FRONTEND_RESET_PASSWORD_URL',
    'http://localhost:5173/reset-password',
)

# Password Hashing (Argon2)
PASSWORD_HASHERS = [
    'django.contrib.auth.hashers.Argon2PasswordHasher',
]

# Custom User Model
AUTH_USER_MODEL = 'accounts.User'

# Django REST Framework & JWT Authentication
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'auth_login': '10/min',
        'auth_register': '5/hour',
        'auth_refresh': '30/min',
        'auth_forgot_password': '5/hour',
    },
}

_JWT_SIGNING_KEY = os.environ.get('DJANGO_JWT_SIGNING_KEY') or (SECRET_KEY if DEBUG else '')

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=30),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': False,
    'BLACKLIST_AFTER_ROTATION': False,
    'UPDATE_LAST_LOGIN': False,
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': _JWT_SIGNING_KEY,
    'AUTH_HEADER_TYPES': ('Bearer',),
    'USER_ID_FIELD': 'id',
    'USER_ID_CLAIM': 'user_id',
    'CHECK_USER_IS_ACTIVE': True,
    'CHECK_REVOKE_TOKEN': True,
    'TOKEN_OBTAIN_SERIALIZER': 'accounts.serializers.DmsTokenObtainPairSerializer',
}

# HttpOnly Refresh Cookie settings (so browser frontend never uses localStorage for tokens)
JWT_REFRESH_COOKIE_NAME = 'dms_refresh_token'
JWT_REFRESH_COOKIE_PATH = '/api/auth/'
JWT_REFRESH_COOKIE_SAMESITE = os.environ.get('DJANGO_COOKIE_SAMESITE', 'Lax').strip()
JWT_REFRESH_COOKIE_SECURE = _env_bool('DJANGO_COOKIE_SECURE', not DEBUG)
JWT_REFRESH_COOKIE_MAX_AGE = int(SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'].total_seconds())

# CORS & CSRF Configuration (explicit origins only — wildcard '*' is never allowed)
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOW_CREDENTIALS = True
_raw_cors = os.environ.get('DJANGO_CORS_ALLOWED_ORIGINS', '')
CORS_ALLOWED_ORIGINS = [o.strip() for o in _raw_cors.split(',') if o.strip()] or (
    [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5174',
        'https://easy-dms-live.netlify.app',
        'https://easy-distributor-system-dms.netlify.app',
    ]
    if DEBUG
    else []
)

_raw_csrf = os.environ.get('DJANGO_CSRF_TRUSTED_ORIGINS', '')
CSRF_TRUSTED_ORIGINS = [o.strip() for o in _raw_csrf.split(',') if o.strip()] or list(CORS_ALLOWED_ORIGINS)


def validate_production_security(
    *,
    debug: bool,
    secret_key: str,
    jwt_signing_key: str,
    allowed_hosts: list[str],
    cors_origins: list[str],
    db_config: dict,
    database_url: str = '',
) -> None:
    """Enforce strict secret, host, CORS, and DB credential requirements when DEBUG is False."""
    if debug:
        return
    if not secret_key or secret_key.startswith('django-insecure-') or len(secret_key) < 32:
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) requires a strong DJANGO_SECRET_KEY (>= 32 chars, not django-insecure-).'
        )
    if not jwt_signing_key or jwt_signing_key.startswith('django-insecure-') or len(jwt_signing_key) < 32:
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) requires a strong DJANGO_JWT_SIGNING_KEY (>= 32 chars).'
        )
    if not allowed_hosts or '*' in allowed_hosts:
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) requires explicit DJANGO_ALLOWED_HOSTS (wildcard * is forbidden).'
        )
    if not cors_origins or '*' in cors_origins:
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) requires explicit DJANGO_CORS_ALLOWED_ORIGINS.'
        )
    if database_url:
        return
    if db_config.get('ENGINE') == 'django.db.backends.sqlite3':
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) forbids SQLite; configure DATABASE_URL (PostgreSQL) or MySQL credentials.'
        )
    if not (db_config.get('NAME') and db_config.get('USER') and db_config.get('PASSWORD') and db_config.get('HOST')):
        raise ImproperlyConfigured(
            'Production mode (DJANGO_DEBUG=False) requires DATABASE_URL or DMS_DB_NAME, DMS_DB_USER, DMS_DB_PASSWORD, and DMS_DB_HOST.'
        )


validate_production_security(
    debug=DEBUG,
    secret_key=SECRET_KEY,
    jwt_signing_key=_JWT_SIGNING_KEY,
    allowed_hosts=ALLOWED_HOSTS,
    cors_origins=CORS_ALLOWED_ORIGINS,
    db_config=DATABASES['default'],
    database_url=_DATABASE_URL,
)

# Security Headers
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
SECURE_REFERRER_POLICY = 'same-origin'

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = _env_bool('DJANGO_SECURE_SSL_REDIRECT', True)
    SECURE_HSTS_SECONDS = int(os.environ.get('DJANGO_SECURE_HSTS_SECONDS', '31536000'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
