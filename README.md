# Easy DMS (Easy Distributor System)

**Easy DMS** is a multi-company **Distributor Management System** with separated **React 19 + TypeScript + Vite + Tailwind CSS** frontend (`frontend/`), **Django 6 + DRF + SimpleJWT + Argon2** API (`backend/`), and **Supabase PostgreSQL 17** database.

**Zero `localStorage` dependency:** All data lives in Supabase PostgreSQL. Short-lived JWT access tokens live strictly in memory, and refresh tokens live strictly in `HttpOnly` cookies managed by Django.

---

## Project Layout

```text
easy-dms/
├── frontend/              # React 19 + TypeScript + Vite + Tailwind CSS (deploys to Netlify)
├── backend/               # Django 6 + DRF + SimpleJWT + Argon2 + Gunicorn + WhiteNoise
│   ├── config/            # settings.py (DATABASE_URL, security headers, cookies), urls.py (/api/health/)
│   ├── accounts/          # Multi-company auth, User, Role (7 global roles), HttpOnly refresh cookie
│   ├── dms/               # Masters, Orders, FEFO Stock, Invoices, Payments, Claims, Transfers
│   ├── Dockerfile         # Production container image (non-root user, healthcheck)
│   ├── start.sh           # Runs migrate, seed_roles, collectstatic, gunicorn
│   └── requirements.txt   # Pinned Python dependencies (psycopg, dj-database-url, whitenoise, gunicorn)
├── docs/                  # DATABASE_SCHEMA.md, API_DOCUMENTATION.md, BACKEND_CONTRACT.md
├── database/              # Legacy MySQL export archive (live DB is Supabase PostgreSQL 17)
├── netlify.toml           # Netlify build + security headers + /api/* proxy template
└── render.yaml            # Render Blueprint for Django API deployment
```

---

## 1. Local Development

### Backend (`backend/`)
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
# Edit backend/.env and paste your Supabase Pooler DATABASE_URL from Dashboard -> Connect
python manage.py migrate
python manage.py seed_roles
python manage.py runserver        # http://localhost:8000 (health: /api/health/)
```

### Frontend (`frontend/`)
```powershell
cd frontend
npm install
npm run dev                     # http://localhost:5173
```

---

## 2. Production Launch Checklist

1. **Database (already provisioned):** Supabase PostgreSQL 17 project `easy-dms` (`meenkidmmrworzdwsfch`, `ap-south-1`), all 30 tables created, 7 roles seeded, RLS locked down.
2. **Backend (Render / Docker):** Deploy `render.yaml` (or `backend/Dockerfile`) and set `DATABASE_URL`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CORS_ALLOWED_ORIGINS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, and `DJANGO_FRONTEND_RESET_PASSWORD_URL`.
3. **Frontend (Netlify):** Uncomment the `/api/*` proxy redirect in [netlify.toml](netlify.toml) pointing to your deployed backend URL so refresh cookies stay first-party (`SameSite=Lax; HttpOnly; Secure`).

---

## 3. Verification Commands

```powershell
# Backend test suite
cd backend
.\.venv\Scripts\python.exe manage.py test --verbosity=2

# Frontend type-check, lint, and production build
cd frontend
npx tsc -b --noEmit
npm run lint
npm run build
```
