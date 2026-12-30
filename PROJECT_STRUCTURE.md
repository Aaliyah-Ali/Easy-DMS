# Easy DMS — Complete Project Structure

> **Project Root:** `c:\Users\DELL\Downloads\easy-dms`  
> **Architecture:** Multi-company Distributor Management System with **React 19 + TypeScript + Vite + Tailwind CSS** in `frontend/`, **Python + Django 6.1.4 + DRF + SimpleJWT + Argon2** in `backend/`, and **MySQL (`dms_db`)**.

---

## 1. High-Level Directory Tree

```text
easy-dms/
├── frontend/
│   ├── src/
│   ├── public/                 # _redirects for SPA routing
│   ├── .env.example
│   ├── HOW-TO-RUN.txt
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.ts
│   ├── tsconfig*.json
│   ├── tailwind.config.js
│   └── postcss.config.js
│
├── backend/
│   ├── config/                 # Django settings, WSGI/ASGI, root URLs
│   ├── accounts/               # Multi-company onboarding, User/Role models, JWT auth & RBAC
│   ├── dms/                    # Business masters, workflows, transfers & atomic services
│   ├── requirements.txt
│   ├── .env.example
│   ├── manage.py
│   └── README.md
│
├── database/
│   └── dms_db_export.sql       # MySQL schema + 7 seeded roles + migration history
│
├── docs/
│   ├── BACKEND_CONTRACT.md
│   ├── DATABASE_SCHEMA.md
│   └── API_DOCUMENTATION.md
│
├── .gitignore
├── HOW-TO-RUN.txt
├── netlify.toml
├── PROJECT_STRUCTURE.md
└── README.md
```

---

## 2. Backend Modules (`backend/`)

| Relative Path | Purpose |
| --- | --- |
| `backend/manage.py` | Django CLI entry point (`runserver`, `migrate`, `seed_roles`, `test`) |
| `backend/requirements.txt` | Exact Python package pins (`Django`, `djangorestframework`, `djangorestframework_simplejwt`, `django-cors-headers`, `argon2-cffi`, `mysqlclient`) |
| `backend/.env.example` | Sanitized template for `DJANGO_SECRET_KEY`, `DMS_DB_*`, `DJANGO_CORS_ALLOWED_ORIGINS` |
| `backend/config/settings.py` | `.env` loader, MySQL config, custom `AUTH_USER_MODEL = 'accounts.User'`, Argon2 hasher, SimpleJWT & CORS settings |
| `backend/config/urls.py` | Mounts `/api/auth/` (`accounts.urls`) and `/api/dms/` (`dms.urls`) |
| `backend/accounts/models.py` | `Company`, `Role` (`roles` JSON permissions), and custom `User` (`AbstractBaseUser`, `password_hash`, `last_login = None`, `linked_distributor`, `linked_retailer`) |
| `backend/accounts/migrations/` | `0001_initial`, `0002_company_user_company`, `0003_user_linked_distributor_user_linked_retailer` |
| `backend/accounts/management/commands/seed_roles.py` | Idempotent seeder creating the exact 7 global roles and 26 permission keys |
| `backend/accounts/permissions.py` | `role_has_permission`, `IsActiveDmsUser`, `HasDmsRolePermission` (no wildcard bypass) |
| `backend/accounts/serializers.py` | Atomic `CompanyRegistrationSerializer`, `DmsTokenObtainPairSerializer`, `CompanyUserCreateSerializer`, `CompanyUserUpdateSerializer`, `CompanySerializer` |
| `backend/accounts/views.py` | Company register/login/refresh/logout/me/profile, roles list, and company-scoped user management |
| `backend/accounts/tests.py` | Multi-company registration, Argon2, RBAC, inactive-user, and cross-tenant user isolation tests |
| `backend/dms/models.py` | All 21 company-scoped DMS & Distributor Transfer tables (`territories`, `distributors`, `beats`, `retailers`, `categories`, `products`, `warehouses`, `batches`, `schemes`, `orders`, `order_items`, `invoices`, `payments`, `claims`, `credit_notes`, `dispatches`, `audit_logs`, `distributor_inventory`, `distributor_demands`, `distributor_transfers`, `distributor_transfer_logs`) |
| `backend/dms/migrations/0001_initial.py` | Initial DMS business & transfer table migration |
| `backend/dms/services.py` | Atomic `@transaction.atomic` + `select_for_update()` workflows (Primary GRN, Secondary FEFO bill & dispatch, Payment settlement, Claim/CreditNote, Same-City Distributor Transfer with batch lineage) |
| `backend/dms/serializers.py` | Tenant-validated serializers for masters, orders, invoices, transfers, and logs |
| `backend/dms/views.py` | `/api/dms/bootstrap/`, master endpoints, order/stock/billing/claim/delivery endpoints, and transfer board endpoints |
| `backend/dms/tests.py` | End-to-end Company A & Company B workflow, same-city transfer, and strict tenant isolation test suite |

---

## 3. Frontend Modules (`frontend/src/`)

| Relative Path | Purpose |
| --- | --- |
| `frontend/src/App.tsx` | Application shell with remote JWT session bootstrap splash & route/tab switch |
| `frontend/src/types/schema.ts` | TypeScript domain models including `CompanyProfile` and Distributor Transfer models |
| `frontend/src/config/rbac.ts` | Authoritative 7 roles, 26 permission keys, `TAB_LABELS`, URL slugs |
| `frontend/src/services/api.ts` | JWT token manager + auto-refresh REST client (`apiRequest`), `mapBootstrapToDatabase`, `fetchStockBoardApi`, and offline demo persistence fallback |
| `frontend/src/context/DmsContext.tsx` | Unified remote API (`localhost` / `VITE_API_URL`) and offline Netlify demo state manager |
| `frontend/src/pages/EasyLoginPage.tsx` | Multi-company `Create Account` & `Sign In` split view (offline demo cards hidden in live API mode) |
| `frontend/src/pages/dms/DistributorsPage.tsx` | Distributors list + inline Territory (Region/City) creation modal |
| `frontend/src/pages/dms/ProductsPage.tsx` | Products & prices + inline Category creation modal |
| `frontend/src/pages/dms/RetailersPage.tsx` | Retailers grouped by beat + inline Beat/Route creation & distributor selection |
| `frontend/src/pages/dms/StockPage.tsx` | Warehouse FEFO batches + Same-City Distributor Demand, Stock Board, Transfers & Audit Logs tabs |
| `frontend/src/pages/dms/UsersPage.tsx` | Super Admin role cards, user management, linked entity assignment, Preview Mode |
| `frontend/src/pages/dms/PrimaryOrdersPage.tsx` | Primary PO creation, approval, dispatch & GRN receipt |
| `frontend/src/pages/dms/SecondaryOrdersPage.tsx` | Secondary shop orders, scheme calculation, Bill & Dispatch |
| `frontend/src/pages/dms/BillsPaymentsPage.tsx` | GST Invoices, printable bill modal, Payment recording & Credit Notes |
| `frontend/src/pages/dms/OffersClaimsPage.tsx` | Schemes & Claim approvals |
| `frontend/src/pages/dms/DeliveriesPage.tsx` | Delivery dispatch tracking & POD |
| `frontend/src/pages/dms/ReportsPage.tsx` | Summary analytics & CSV exports |
| `frontend/src/pages/dms/SettingsPage.tsx` | Company billing settings & activity log |
| `frontend/src/pages/dms/BarcodeScannerPage.tsx` | Role-scoped camera + manual barcode scanner |
