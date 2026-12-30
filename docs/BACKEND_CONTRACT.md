# DMS Backend & Shared-Database Contract

This frontend is **100% aligned** with the *Distributor Management System (DMS) Project Handbook* (Pages 8–9 ER Diagram). It runs cleanly offline via `localStorage` right now, and isolates all data access behind `src/services/api.ts` so the backend team can connect PostgreSQL / MySQL + REST APIs without rewriting the UI.

## 1. Key Frontend Files for Backend Engineers

| File | Purpose |
| --- | --- |
| `src/types/schema.ts` | Exact TypeScript schema mirroring the PDF ER diagram (`snake_case` field names). |
| `src/config/rbac.ts` | Single source of truth for the **7 PDF roles**, permissions (`module:action`), and allowed screens. |
| `src/services/api.ts` | Data adapter (`USE_REMOTE_API`, `VITE_API_URL`, storage helpers). Swap localStorage calls for `fetch()` here. |
| `src/data/seedData.ts` | Sample rows for every table to seed your dev database. |

## 2. Role-Based Access Control (7 PDF Roles)

| Role ID (`roles.id`) | Screen Access | Core Responsibilities |
| --- | --- | --- |
| `super_admin` | Home, Users & Roles, Distributors, Products, Reports, Settings | Users, roles, masters, settings, silo slots, audit log |
| `company_manager` | Home, Distributors, Products, Company Orders, Offers & Claims, Reports | Approve distributors, manage products/offers, approve primary orders & claims |
| `distributor` | Home, Buy from Company, Shop Orders, My Stock, Bills & Money, Offers & Claims | Primary PO + GRN, secondary billing & dispatch, stock batches, claims |
| `salesman` | Home, Shops & Route, Take Order, Collect Payment | Beat/route shops, secondary orders, payment collection |
| `retailer` | Home, Order Items, My Bills & Balance | Place secondary orders, view invoices & balance |
| `accountant` | Home, Bills & Payments, Credit Notes, Reports | Record payments, credit notes, ageing (0-30/31-60/60+) & GST summary |
| `delivery_staff` | Home, Deliveries | View assigned dispatches, confirm delivery (POD) or failed attempt |

## 3. Exact Database Tables Used

- `roles`, `users` *(shared across future silos via `silo_id`)*
- `territories`, `distributors`
- `beats`, `retailers`
- `categories`, `products` *(shared across future silos via `silo_id`)*
- `warehouses`, `batches`
- `orders` (`type = 'P' | 'S'`), `order_items`
- `invoices`, `payments`
- `schemes`, `claims`, `credit_notes`
- `dispatches`, `audit_logs`, `settings`

## 4. Recommended REST Endpoints (`VITE_API_URL`)

- `POST /auth/login` → returns `{ token, user, role }`
- `GET/POST/PATCH /users`, `/distributors`, `/retailers`, `/products`
- `GET/POST /stock/batches`, `PATCH /stock/batches/:id`
- `GET/POST /orders?type=P|S`, `PATCH /orders/:id/status`, `POST /orders/:id/grn`, `POST /orders/:id/bill`
- `GET /invoices`, `POST /payments`, `GET /credit-notes`
- `GET/POST /schemes`, `GET/POST /claims`, `PATCH /claims/:id/resolve`
- `GET /dispatches`, `PATCH /dispatches/:id/deliver`, `PATCH /dispatches/:id/fail`
- `GET /reports/summary`, `GET /audit-logs`, `GET/PUT /settings`

## 5. Multi-Silo Integration Space (4 Total Silos)

Reserved slots live in `Settings → Connected Systems` (`db.silos`):
1. **Silo 1 (This App)** — Distributor Management System (DMS)
2. **Silo 2 (Planned)** — Manufacturing / Factory ERP *(shares `products`, `batches`, `warehouses`)*
3. **Silo 3 (Planned)** — Customer / Retail Storefront *(shares `users`, `retailers`, `products`, `orders`)*
4. **Silo 4 (Planned)** — Central Finance & HR *(shares `invoices`, `payments`, `credit_notes`, `users`)*
