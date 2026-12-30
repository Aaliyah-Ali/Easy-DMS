# Easy DMS — REST API Documentation

All protected endpoints use **Bearer JWT Authentication** (`Authorization: Bearer <access_token>`), **tenant isolation** via `request.user.company_id`, and **RBAC permission enforcement** via `roles.permissions` JSON keys.

Base URL (local development): `http://127.0.0.1:8000/api`

---

## 1. Authentication & Tenant Onboarding (`/api/auth/...`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/auth/register-company/` | Public (`AllowAny`) | Atomically creates a new independent `Company` + its first `Super Admin` user and returns JWT tokens + company profile |
| `POST` | `/auth/login/` | Public (`AllowAny`) | Email + Argon2 password login; returns `access` (30m), `refresh` (7d), and `user` |
| `POST` | `/auth/refresh/` | Public (`AllowAny`) | Refreshes JWT access token; rejects inactive users/companies |
| `POST` | `/auth/logout/` | Authenticated | Stateless logout acknowledgment |
| `GET` | `/auth/me/` | Authenticated | Returns current authenticated `user`, `role`, and `company` |
| `GET`, `PATCH` | `/auth/company/` | `GET`: Authenticated, `PATCH`: `settings:manage` | Read or update current company's billing prefixes, GST, credit days |
| `GET` | `/auth/roles/` | `roles:view` / `users:manage` | Lists all 7 system roles (`Super Admin` excluded when assigning operational users) |
| `GET`, `POST` | `/auth/users/` | `users:manage` | Lists company users or creates an operational user inside `request.user.company_id` |
| `GET`, `PATCH` | `/auth/users/<id>/` | `users:manage` | Reads or updates role, status (`active`/`inactive`), contact number, or entity links inside same company |

---

## 2. Bootstrap & Master Data (`/api/dms/...`)

| Method | Endpoint | Permission Key | Description |
|---|---|---|---|
| `GET` | `/dms/bootstrap/` | Authenticated | Single company-scoped & strictly role/entity-filtered snapshot (`users`, `territories`, `distributors`, `beats`, `retailers`, `categories`, `products`, `warehouses`, `batches`, `schemes`, `orders`, `invoices`, `payments`, `claims`, `credit_notes`, `dispatches`, `audit_logs`, and transfer records — returning only datasets permitted for the caller's role and linked distributor/retailer) |
| `GET`, `POST` | `/dms/territories/` | `GET`: `distributors:view\|approve`, `settings:manage`, `reports:view`, `stock:view` · `POST`: `distributors:approve`, `settings:manage` | List (scoped for Distributor) or create territory (`name`, explicit `region`, explicit `city`) |
| `GET`, `POST` | `/dms/distributors/` | `GET`: `distributors:*`, `orders:primary_*`, `stock:view`, `retailers:manage`, `reports:view`, `users:manage` · `POST`: `distributors:approve`, `settings:manage` | List (scoped to linked distributor for Distributor/Salesman) or create distributors |
| `PATCH` | `/dms/distributors/<id>/status/` | `distributors:approve` | Approve (`Active`, auto-creates default godown) or `Blocked` |
| `GET`, `POST` | `/dms/beats/` | `GET`: `retailers:view\|manage`, `orders:secondary_create`, `users:manage` · `POST`: `retailers:manage`, `settings:manage`, `users:manage` | List (scoped by linked distributor/salesman/retailer) or create delivery beats/routes |
| `GET`, `POST` | `/dms/retailers/` | `GET`: `retailers:view\|manage`, `orders:secondary_*`, `users:manage` · `POST`: `retailers:manage` | List (scoped to linked distributor/retailer) or create shops |
| `GET`, `POST` | `/dms/categories/` | `GET`: `products:*`, `schemes:view`, `stock:view`, `orders:primary_create`, `orders:secondary_create`, `reports:view` · `POST`: `products:manage`, `settings:manage` | List or create product categories |
| `GET`, `POST` | `/dms/products/` | `GET`: `products:*`, `stock:view`, `orders:*_create`, `schemes:view`, `reports:view` · `POST`: `products:manage` | List or create catalog products (MRP, PTS, PTR, GST %) |
| `PATCH` | `/dms/products/<id>/` | `products:manage` | Toggle status or update product prices |

---

## 3. Inventory & Workflows (`/api/dms/...`)

| Method | Endpoint | Permission Key | Description |
|---|---|---|---|
| `GET`, `POST` | `/dms/warehouses/` | `stock:view` / `stock:manage` | List or create distributor warehouses |
| `GET`, `POST` | `/dms/batches/` | `GET`: `stock:view\|manage`, `reports:view` · `POST`: `stock:manage` | List (scoped to linked distributor) or add warehouse stock batches (mirrors into `DistributorInventory`) |
| `POST` | `/dms/batches/<id>/adjust/` | `stock:manage` | Adjust stock delta safely (`select_for_update()`) |
| `GET`, `POST` | `/dms/schemes/` | `GET`: `schemes:*`, `orders:*_create` · `POST`: `schemes:manage` | List or create discount/free-qty schemes (`product_ids`, `rule_json`) |
| `PATCH` | `/dms/schemes/<id>/toggle/` | `schemes:manage` | Toggle scheme Active/Inactive |
| `GET`, `POST` | `/dms/orders/` | `GET`: `orders:primary_*`, `orders:secondary_*` · `POST`: `orders:*_create` | List role/entity-scoped orders (`?type=P\|S`) or create Primary/Secondary order with scheme computation |
| `PATCH` | `/dms/orders/<id>/status/` | `orders:primary_approve` / `orders:secondary_manage` | Approve, Dispatched, or Reject order |
| `POST` | `/dms/orders/<id>/grn/` | `orders:primary_create` | Receive Primary order GRN into warehouse stock & generate Primary GST Invoice |
| `POST` | `/dms/orders/<id>/bill-dispatch/` | `orders:secondary_manage` / `invoices:create` | FEFO deduct batches, create Secondary GST Invoice, and assign Dispatch (`Out for Delivery`) |
| `GET` | `/dms/invoices/` | `invoices:view` / `payments:record` / `reports:view` | Company & role-scoped GST invoices (disallowed for Delivery Staff) |
| `GET`, `POST` | `/dms/payments/` | `payments:record` | Record payment (`Cash`, `UPI`, `Bank`, `Cheque`) and update Invoice balance/status |
| `GET`, `POST` | `/dms/claims/` | `claims:create` / `claims:approve` | Raise claim (`Damaged`, `Expired`, `Scheme`, `Freight`) |
| `POST` | `/dms/claims/<id>/resolve/` | `claims:approve` | Approve (issues `CreditNote`) or Reject claim |
| `GET` | `/dms/credit-notes/` | `credit_notes:view` / `claims:approve` | List credit notes |
| `GET` | `/dms/dispatches/` | `dispatches:view` / `dispatches:update` | Delivery schedule |
| `POST` | `/dms/dispatches/<id>/deliver/` | `dispatches:update` | Mark Delivered with mandatory `pod_note` |
| `POST` | `/dms/dispatches/<id>/fail/` | `dispatches:update` | Mark Failed delivery with reason |
| `GET` | `/dms/reports/summary/` | `reports:view` | Sales, collection, pending dues, and stock alerts summary |
| `GET` | `/dms/audit-logs/` | `settings:manage` / `reports:view` | Recent company activity logs |

---

## 4. Distributor-to-Distributor Transfers (`/api/dms/transfers/...`)

- **Business Rule Enforced Atomically:** Only distributors inside the **same company**, **same region**, and **same city** (not self) with `Active` status and `available_quantity > 0` are eligible. Batch lineage (`original_batch_no`, `source_distributor_batch_no`, `distributor_batch_no`) and destination warehouse FEFO batches are preserved across transfers.

| Method | Endpoint | Permission Key | Description |
|---|---|---|---|
| `GET` | `/dms/transfers/inventory/` | `stock:view` / `stock:manage` | Distributor inventory lots with batch lineage |
| `GET`, `POST` | `/dms/transfers/demands/` | `GET`: `stock:view\|manage`, `POST`: `stock:manage` | List or raise distributor stock shortage demand (`product_id`, `required_quantity`, `priority`) |
| `GET` | `/dms/transfers/stock-board/` | `stock:view` / `stock:manage` | View eligible surplus stock lots from peer distributors in the same company + region + city |
| `GET`, `POST` | `/dms/transfers/requests/` | `GET`: `stock:view\|manage`, `POST`: `stock:manage` | Request transfer from `source_inventory_id` (optionally linked to `demand_id`) |
| `POST` | `/dms/transfers/requests/<id>/approve/` | `stock:manage` | Approve `REQUESTED` transfer (source distributor or company manager) |
| `POST` | `/dms/transfers/requests/<id>/complete/` | `stock:manage` | Atomically deduct source stock, credit destination lot + destination warehouse batch, update demand, write log |
| `POST` | `/dms/transfers/requests/<id>/reject/` | `stock:manage` | Reject open transfer |
| `POST` | `/dms/transfers/requests/<id>/cancel/` | `stock:manage` | Cancel open transfer by requester |
| `GET` | `/dms/transfers/logs/` | `stock:view` / `stock:manage` | Full transfer audit trail |
