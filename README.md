<div align="center">

# Easy DMS — Distributor Management System

**Multi-Company B2B Distribution, FEFO Inventory, GST Billing, Beat Routing & Delivery Platform**

Run your entire distribution chain from **Company → Distributor → Salesman → Retailer → Accountant → Delivery Staff** with role-based color-coded dashboards, batch-expiry (FEFO) tracking, automatic trade schemes, printable GST invoices, barcode scanning, and live PostgreSQL persistence — with **zero `localStorage` dependency**.

![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2B-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Django 6](https://img.shields.io/badge/Django-6%20DRF-092E20?style=for-the-badge&logo=django&logoColor=white)
![Supabase PostgreSQL](https://img.shields.io/badge/Supabase-PostgreSQL%2017-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Netlify](https://img.shields.io/badge/Live%20on-Netlify-00C7B7?style=for-the-badge&logo=netlify&logoColor=white)

### [Open Live App → easy-dms-live.netlify.app](https://easy-dms-live.netlify.app) · [API Health Check](https://easy-dms-live.netlify.app/api/health/)

<sub>Screenshots below were captured directly from the live production app using an isolated sample company (<b>Apex Healthcare &amp; FMCG</b>, code <code>CMP-0006</code>) with dummy records across all 7 roles.</sub>

[Visual Tour](#-visual-tour) • [7 User Roles](#-7-color-coded-roles) • [Features](#-features) • [How to Use](#-how-to-use) • [Architecture](#-tech-stack--architecture) • [Security](#-security--data-protection) • [Local Setup](#-local-development)

</div>

---

## Visual Tour

### Sign In & Multi-Company Onboarding
Each company gets its own isolated workspace (`company_id`), custom GSTIN, invoice/order prefixes, and role-redirected dashboards.

<div align="center">
  <img src="docs/screenshots/01-login-page.png" alt="Easy DMS Multi-Company Login and Create Account Screen" width="840">
  <br><sub><b>Multi-Company Login &amp; Onboarding</b> — Sign in with email/password or click <i>Create Account</i> to launch a new company workspace in seconds.</sub>
</div>

---

### Super Admin Control Center
Manage every team member across all 7 roles, approve/block distributors, maintain the master GST price list, monitor sales & ageing reports, and audit every action.

| Super Admin Dashboard | Users & Roles Directory (8 Users / 7 Roles) |
| :---: | :---: |
| ![Super Admin Dashboard with Live Counts](docs/screenshots/02-admin-dashboard.png) | ![All Registered Users across 7 Roles](docs/screenshots/03-admin-users-roles.png) |

| Distributors Network & Credit Limits | Products, MRP / PTS / PTR & GST Price List |
| :---: | :---: |
| ![Distributors Active and Pending Approval](docs/screenshots/04-distributors.png) | ![Products and Prices Table with HSN and GST](docs/screenshots/05-products-prices.png) |

| Simple Reports, Ageing & GST Summary | Company Settings & Live Audit Log |
| :---: | :---: |
| ![Sales, Ageing Buckets, GST Bills and Warehouse Summary](docs/screenshots/06-reports-audit.png) | ![Company Settings and Recent Activity Audit Log](docs/screenshots/07-settings.png) |

---

### Company Manager Operations
Approve distributor primary orders with a 4-stage visual tracker, manage trade schemes (*Buy X Get Y*, *% Discounts*), and approve damaged/expired claims (automatically generating credit notes).

| Primary Company Orders (4-Step Tracker) | Offers & Claims Approvals |
| :---: | :---: |
| ![Company Orders Submitted and Received](docs/screenshots/08-manager-primary-orders.png) | ![Pending and Approved Distributor Claims](docs/screenshots/09-offers-claims.png) |

---

### Distributor Workspace, FEFO Stock & GST Billing
Receive company goods via GRN, track batch expiry (**FEFO** — *First Expired, First Out* with near-expiry alerts), process shop orders with auto-applied schemes, print GST tax invoices, and collect payments.

| Distributor Dashboard (Live KPIs) | My Stock — FEFO Batches & Expiry Alerts |
| :---: | :---: |
| ![Distributor Home KPIs and Quick Actions](docs/screenshots/10-distributor-home.png) | ![FEFO Stock Batches with Near Expiry Alerts and Quick Adjust](docs/screenshots/11-distributor-stock-fefo.png) |

| Secondary Shop Orders & Auto-Applied Offers | Bills, Payments & Receipts |
| :---: | :---: |
| ![Shop Orders with Applied Scheme Discounts](docs/screenshots/12-secondary-orders.png) | ![Partial and Paid Invoices with Recent Payments](docs/screenshots/13-bills-payments.png) |

<div align="center">
  <img src="docs/screenshots/13b-invoice-modal.png" alt="Printable GST Tax Invoice Preview Modal" width="660">
  <br><sub><b>Printable GST Tax Invoice (<code>APX-S-1003</code>)</b> — Auto-calculated subtotal, trade offer discount, CGST/SGST split, paid amount, and balance due with one-click Print / Save PDF.</sub>
</div>

---

### Salesman, Retailer, Accountant & Delivery Staff
Every field and finance role gets a focused, distraction-free, color-coded interface with only the actions it needs.

| Salesman — Shops & Daily Beat Route | Retailer (Shop) — Ordering & Balance |
| :---: | :---: |
| ![Salesman Beat Routes with Live Pending Balances](docs/screenshots/14-salesman-shops-route.png) | ![Retailer Dashboard with Orders, Balance and Active Offers](docs/screenshots/19-retailer-home.png) |

| Accountant — Auto-Generated Credit Notes | Delivery Staff — Dispatch & Proof of Delivery |
| :---: | :---: |
| ![Credit Note CN-1001 Generated from Approved Claim](docs/screenshots/15-credit-notes.png) | ![Delivery Staff Out for Delivery and POD Confirmation](docs/screenshots/16-deliveries.png) |

---

### Barcode / QR Scanner & Mobile Experience
Verify packages and lookup batches via USB/handheld scanners or live device camera (`html5-qrcode`). Responsive mobile layout includes a dedicated bottom navigation bar.

| Barcode & QR Scanner (Manual + Camera) | Mobile Responsive View (Distributor) |
| :---: | :---: |
| ![Barcode Scanner with Manual Entry, Camera and Quick Test Pills](docs/screenshots/17-barcode-scanner.png) | <img src="docs/screenshots/18-mobile-distributor.png" alt="Mobile Responsive Distributor Dashboard" width="270"> |

---

## 7 Color-Coded Roles

| Role | Accent | Main Screens & Capabilities |
| :--- | :---: | :--- |
| **Super Admin** | Slate | Users & roles, approve/block distributors, master products & GST rates, reports, company settings & audit log |
| **Company Manager** | Blue | Approve distributors, approve/dispatch primary company orders, launch trade offers, approve claims |
| **Distributor** | Emerald | Place primary orders + GRN, manage FEFO godown stock, bill shop orders, collect payments, raise claims |
| **Salesman** | Amber | Daily beat/route shop list, live shop balances, take secondary orders, collect Cash/UPI/Bank payments |
| **Retailer (Shop)** | Purple | Place restock orders with auto-applied schemes, view bills, track pending balance |
| **Accountant** | Teal | Verify bills, record Cash/UPI/Bank/Cheque payments, review credit notes, export GST & ageing CSV reports |
| **Delivery Staff** | Orange | View assigned deliveries, scan package barcodes, mark **Delivered** with receiver POD note or **Could Not Deliver** |

---

## Features

- **True Multi-Company Isolation:** Every table and API query is strictly scoped to `company_id`, supporting multiple independent businesses on the same PostgreSQL database.
- **Zero `localStorage` Dependency:** All state lives in **Supabase PostgreSQL 17**. Short-lived JWT access tokens live strictly in JS memory, and refresh tokens live strictly in `HttpOnly; Secure; SameSite=Lax` cookies.
- **FEFO Batch Inventory Management:** Stock batches are sorted by earliest expiry date first, highlighting **Near Expiry** batches in amber, with one-tap `−1 / +1` stock adjustments and automatic deduction on billing.
- **Automatic Trade Schemes:** Configure *Buy X Get Y Free* or *% Bulk Discount* schemes scoped to specific products and date windows — automatically calculated when orders are placed.
- **End-to-End Billing & GST Invoices:** One-click **Make Bill & Send Delivery** deducts FEFO stock, generates sequential tax invoices (`CGST`/`SGST` split), dispatches to delivery staff, and renders a print/PDF-ready invoice preview.
- **Claims → Auto Credit Notes:** Approving a damaged or expired claim automatically generates a numbered Credit Note (`CN-1001`, etc.) visible to both the distributor and accountant.
- **Beat & Route Management:** Group retail shops into daily routes (e.g., *Monday — Sitabuldi & Dhantoli*) with live pending balance indicators and one-tap **Take Order** / **Collect Money** buttons.
- **Barcode & Camera Scanning:** Supports handheld USB scanners, manual lookup pills, and live camera QR/barcode scanning via `html5-qrcode`.
- **Reports, Ageing & Audit Trail:** Sales summaries, `0–30 / 31–60 / 60+` day receivables ageing buckets, GST bill ledger, warehouse batch summary, CSV export, print view, and immutable activity logs.

---

## How to Use

1. **Launch a Company:** Open [easy-dms-live.netlify.app](https://easy-dms-live.netlify.app), click **Create Account**, and enter your company name, GSTIN, phone, address, and Super Admin credentials.
2. **Set Up Masters (Super Admin):**
   - Configure invoice/order prefixes and default credit days in **Settings**.
   - Create territories and add distributors in **Distributors** (approve pending ones to auto-create their main godown).
   - Add categories and SKUs with `MRP`, `PTS` (distributor rate), `PTR` (shop rate), `HSN`, and `GST %` in **Products & Prices**.
   - Create staff accounts for Manager, Distributor, Salesman, Retailer, Accountant, and Delivery Staff in **Users & Roles**.
3. **Stock & Trade Schemes:**
   - **Company Manager** launches schemes in **Offers & Claims**.
   - **Distributor** adds initial godown batches in **My Stock** or places a primary order in **Buy from Company**.
4. **Primary Order → GRN:** Manager approves and dispatches the primary order → Distributor clicks **Receive Goods (GRN)** to auto-add batch stock and create the company invoice.
5. **Beat Order → Bill → FEFO Deduction:** Salesman (from **Shops & Route**) or Retailer submits a shop order → Distributor clicks **Make Bill & Send Delivery** (auto-applies active schemes, deducts earliest-expiry batch stock, creates GST invoice + dispatch).
6. **Delivery Confirmation (POD):** Delivery Staff opens **Deliveries** (or **Barcode Scanner**), verifies the package, and records **Mark Delivered** with receiver proof note.
7. **Payments & Credit Notes:** Accountant/Distributor/Salesman records `Cash`, `UPI`, `Bank`, or `Cheque` payments in **Bills & Money** (updates invoice status: `Unpaid → Partial → Paid`). Damaged/expired claims approved by the Manager auto-issue **Credit Notes**.
8. **Monitor & Export:** Review live KPIs, ageing buckets, GST totals, and warehouse batches in **Reports** (Print or Download CSV), and inspect every login/action in **Settings → Recent Activity Log**.

---

## Tech Stack & Architecture

```mermaid
flowchart LR
    U["Browser / Mobile Web"] --> N["Netlify CDN\nReact 19 + TypeScript + Vite\n(easy-dms-live.netlify.app)"]
    N -->|"/api/* proxy (200!)\nSame-origin cookies"| EF["Supabase Edge Function\n(easy-dms-api · Deno)"]
    EF --> DB[("Supabase PostgreSQL 17\n30 Tables · RLS Locked\n(Mumbai ap-south-1)")]
    DJ["Optional Self-Hosted Backend\nDjango 6 + DRF + Gunicorn\n(backend/ · render.yaml)"] -.-> DB
```

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS 3.4, `lucide-react`, `html5-qrcode` |
| **Live Serverless API** | Supabase Edge Functions (`supabase/functions/easy-dms-api/`, Deno runtime, `postgresjs`) |
| **Alternative API Backend** | Django 6, Django REST Framework, SimpleJWT, Argon2, Gunicorn, WhiteNoise (`backend/`) |
| **Database** | Supabase PostgreSQL 17 (`ap-south-1`, 30 relational tables, 7 global roles seeded) |
| **Hosting & Proxy** | Netlify (`frontend/public/_redirects` & `netlify.toml` proxy `/api/*` for first-party cookies) |

> **Why Supabase Edge Functions live?** The project includes both a full Django 6 backend (`backend/`) and a matching serverless Edge API (`supabase/functions/easy-dms-api/`). Running the live deployment on Netlify + Supabase Edge Functions + Supabase Postgres keeps everything **100% free ($0/month)** with cold-start speed close to Mumbai (`ap-south-1`), while letting teams switch to self-hosted Django via Docker/Render anytime.

---

## Security & Data Protection

- **Zero `localStorage` / `sessionStorage`:** Access tokens exist purely in JS memory; refresh tokens use `HttpOnly; Secure; SameSite=Lax` cookies (impossible for XSS to read).
- **Strong Hashing & Revocation:** `PBKDF2-SHA256` (120,000 iterations) on Edge API and `Argon2` on Django, plus password-fingerprint (`pwd_fp`) JWT claims that immediately invalidate old tokens after a password change.
- **Row-Level Security (RLS):** Enabled across all 30 public tables in Supabase with `anon`/`authenticated` PostgREST privileges revoked — all access flows strictly through the authenticated API.
- **RBAC + Tenant Isolation:** Every endpoint validates both permission keys and `company_id` ownership server-side.
- **Hardened Headers & Rate Limits:** `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy: camera=(self)`, and IP-based login/registration rate limiting.

---

## Project Layout

```text
easy-dms/
├── frontend/                   # React 19 + TypeScript + Vite + Tailwind CSS
│   ├── public/_redirects       # First-party /api/* proxy + SPA fallback
│   └── src/
│       ├── components/         # Layout, InvoicePrintModal, BarcodeCameraScanner, UI primitives
│       ├── config/rbac.ts      # 7 roles, tab labels & permission mappings
│       ├── context/DmsContext.tsx
│       └── pages/dms/          # 14 role-aware operational screens
├── supabase/functions/easy-dms-api/  # Live Deno Edge API (auth, db, routes_auth, routes_dms)
├── backend/                    # Full Django 6 + DRF + SimpleJWT + Argon2 API + Dockerfile
│   ├── config/                 # settings.py, urls.py (/api/health/)
│   ├── accounts/               # Multi-company auth, User, Role, HttpOnly refresh cookie
│   └── dms/                    # Masters, Orders, FEFO Stock, Invoices, Payments, Claims, Transfers
├── docs/
│   ├── screenshots/            # Live captured UI screenshots featured above
│   ├── API_DOCUMENTATION.md
│   ├── BACKEND_CONTRACT.md
│   └── DATABASE_SCHEMA.md
├── database/                   # Legacy SQL export archive
├── netlify.toml                # Netlify build, /api/* rewrite & security headers
└── render.yaml                 # Render Blueprint for optional Django deployment
```

---

## Local Development

### Backend (`backend/`)
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
# Paste your Supabase Pooler DATABASE_URL inside backend/.env
python manage.py migrate
python manage.py seed_roles
python manage.py runserver 8001   # Health check: http://127.0.0.1:8001/api/health/
```

### Frontend (`frontend/`)
```powershell
cd frontend
npm install
npm run dev                       # http://localhost:5173 (proxies /api to backend)
```

### Verification Commands
```powershell
# Django test suite (20 tests)
cd backend
.\.venv\Scripts\python.exe manage.py test --verbosity=2

# Frontend type-check, lint, and production build
cd frontend
npx tsc -b --noEmit
npm run lint
npm run build
```

---

<div align="center">
  Built with React 19, TypeScript, Tailwind CSS, Django 6, Supabase PostgreSQL 17 &amp; Netlify • Maintained by <a href="https://github.com/Aaliyah-Ali">Aaliyah Ali</a>
</div>
