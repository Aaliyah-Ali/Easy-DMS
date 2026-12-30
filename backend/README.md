# Easy DMS — Backend API (Django + DRF + Supabase PostgreSQL)

Independent Python / Django REST Framework backend for **Easy DMS**, connected to **Supabase PostgreSQL 17** (`meenkidmmrworzdwsfch`, region `ap-south-1`).

## Quick Start (Local)

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
copy .env.example .env       # Paste your Supabase Pooler DATABASE_URL + random secrets
python manage.py migrate
python manage.py seed_roles
python manage.py runserver   # http://localhost:8000 (health check: /api/health/)
```

## Security & Architecture Highlights

- **Password hashing:** Argon2 (`argon2-cffi`)
- **Authentication:** Short-lived JWT access token (30m, held in JS memory only) + 7d refresh token in an **`HttpOnly; SameSite=Lax`** cookie (`dms_refresh_token`, `Secure=True` in production).
- **Zero `localStorage`:** Browser JS never stores passwords, session state, or JWT tokens in `localStorage`/`sessionStorage`.
- **Database protection:** Supabase RLS is enabled on all 30 tables with `anon`/`authenticated` Data API privileges revoked. Only Django accesses Postgres server-side over TLS (`DATABASE_URL`).
- **Tenant isolation:** Every query and mutation is strictly scoped by `request.user.company_id` and linked distributor/retailer entity.
- **RBAC:** Exact 7 global roles with 26 JSON permission keys (`roles.permissions`), no wildcard bypass.
- **Concurrency:** Atomic `@transaction.atomic` + `select_for_update()` for GRN stock receipts, FEFO billing/dispatch, payments, claims/credit notes, and same-city distributor transfers.
- **Health Check:** `GET /api/health/` verifies live database connectivity (`SELECT 1`).

## Running Automated Tests

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py test --verbosity=2
```

## Production Launch (Docker / Render)

- `Dockerfile` + `start.sh` run `migrate`, `seed_roles`, `collectstatic`, and `gunicorn`.
- Root `render.yaml` provides a ready-to-deploy Blueprint.
- Production mode (`DJANGO_DEBUG=False`) fails fast unless `DJANGO_SECRET_KEY`, `DJANGO_JWT_SIGNING_KEY`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CORS_ALLOWED_ORIGINS`, and `DATABASE_URL` are explicitly configured.
