# Easy DMS — Multi-Company Database Schema & ER Architecture

This document defines the implemented MySQL (`dms_db`) database schema for **Easy DMS**, reconciled from `er_page.pdf`, `DMS_Project_Handbook.pdf`, `Distributor_DOC.docx`, and `frontend/src/types/schema.ts`.

---

## 1. Conflict Reconciliations & Design Decisions

1. **Tenant Isolation (`companies` / `company_id`)**
   - Every company registers independently via `POST /api/auth/register-company/` which atomically creates a `Company` row (`companies`) and its first `Super Admin` user (`users`).
   - Master and transactional tables either reference `company_id` directly (`territories`, `users`, `distributors`, `beats`, `categories`, `products`, `schemes`, `orders`, `invoices`, `credit_notes`, `audit_logs`) or inherit tenant ownership strictly through a non-null foreign key chain (`retailers -> distributors.company_id`, `warehouses -> distributors.company_id`, `batches -> warehouses.distributor.company_id`, `order_items -> orders.company_id`, `payments -> invoices.company_id`, `dispatches -> orders.company_id`, `claims -> distributors.company_id`, `distributor_inventory -> distributors.company_id`, `distributor_demands -> distributors.company_id`, `distributor_transfers -> from_distributor.company_id`, `distributor_transfer_logs -> from_distributor.company_id`).
2. **Global Roles (`roles`)**
   - The `roles` table stays **global** with exactly 7 approved operational/admin roles (`Super Admin`, `Company Manager`, `Distributor`, `Salesman`, `Retailer`, `Accountant`, `Delivery Staff`) seeded idempotently via `python manage.py seed_roles`.
   - Each role stores application RBAC permissions in `roles.permissions` (MySQL `JSON`, e.g. `{"products:view": true}`).
3. **Global Login Email (`users.email`)**
   - `users.email` remains globally `UNIQUE` so authentication uses email + Argon2 password directly without requiring a separate company slug on login.
4. **Territory Hierarchy (`region` & `city`)**
   - Reconciles `er_page.pdf` (`territories(id, name, region)`) with `Distributor_DOC.docx` (region + city matching for transfers) by requiring explicit `city` (`VARCHAR(100)`) alongside `region` (`VARCHAR(100)`) and `company_id` on `territories`. No silent inference from territory names occurs.
5. **User Entity Links (`linked_distributor_id`, `linked_retailer_id`)**
   - Explicit nullable foreign keys on `users` link Distributor/Salesman/Accountant/Delivery users to a `Distributor` and Retailer users to a `Retailer`, serialized as `linked_entity_id` for the React frontend.
6. **`silo_id` Placeholder Isolation**
   - `silo_id` exists strictly as a frontend integration placeholder (`SiloConnection`) and is never used as `company_id`.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    COMPANIES ||--o{ USERS : employs
    ROLES ||--o{ USERS : assigns
    COMPANIES ||--o{ TERRITORIES : defines
    COMPANIES ||--o{ DISTRIBUTORS : owns
    TERRITORIES ||--o{ DISTRIBUTORS : covers
    DISTRIBUTORS ||--o{ USERS : links_staff
    RETAILERS ||--o{ USERS : links_shop
    COMPANIES ||--o{ BEATS : configures
    USERS ||--o{ BEATS : assigned_salesman
    DISTRIBUTORS ||--o{ RETAILERS : supplies
    BEATS ||--o{ RETAILERS : groups
    COMPANIES ||--o{ CATEGORIES : catalogs
    CATEGORIES ||--o{ PRODUCTS : classifies
    COMPANIES ||--o{ PRODUCTS : sells
    DISTRIBUTORS ||--o{ WAREHOUSES : operates
    WAREHOUSES ||--o{ BATCHES : stores
    PRODUCTS ||--o{ BATCHES : stocked_in
    COMPANIES ||--o{ SCHEMES : runs
    SCHEMES }o--o{ PRODUCTS : applies_to
    COMPANIES ||--o{ ORDERS : tracks
    DISTRIBUTORS ||--o{ ORDERS : places_or_receives
    RETAILERS ||--o{ ORDERS : places_secondary
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : ordered_as
    ORDERS ||--o{ INVOICES : bills
    INVOICES ||--o{ PAYMENTS : receives
    ORDERS ||--o{ DISPATCHES : ships
    INVOICES ||--o{ DISPATCHES : billed_with
    DISTRIBUTORS ||--o{ CLAIMS : raises
    CLAIMS ||--o{ CREDIT_NOTES : issues
    DISTRIBUTORS ||--o{ DISTRIBUTOR_INVENTORY : holds_lot
    PRODUCTS ||--o{ DISTRIBUTOR_INVENTORY : lot_product
    DISTRIBUTORS ||--o{ DISTRIBUTOR_DEMANDS : requests
    PRODUCTS ||--o{ DISTRIBUTOR_DEMANDS : demanded_product
    DISTRIBUTORS ||--o{ DISTRIBUTOR_TRANSFERS : sends_stock
    DISTRIBUTORS ||--o{ DISTRIBUTOR_TRANSFERS : receives_stock
    DISTRIBUTOR_INVENTORY ||--o{ DISTRIBUTOR_TRANSFERS : source_lot
    DISTRIBUTOR_TRANSFERS ||--o{ DISTRIBUTOR_TRANSFER_LOGS : audits
```

---

## 3. Core Tables Overview

| Table | Domain | Company Scope | Key Verified Columns, Types & Constraints |
|---|---|---|---|
| `companies` | Auth / Tenant | Self (`id`) | `id` (`INT PK`), `name` (`VARCHAR(200)`), `code` (`VARCHAR(40) UNIQUE`), `gst_no` (`VARCHAR(30)`), `address` (`LONGTEXT NULL`), `phone` (`VARCHAR(20)`), `invoice_prefix` (`VARCHAR(20)`), `order_prefix` (`VARCHAR(20)`), `default_credit_days` (`INT UNSIGNED`), `status` (`VARCHAR(20)`) |
| `roles` | Auth / RBAC | Global (`id` 1..7) | `id` (`INT PK`), `name` (`VARCHAR(100) UNIQUE`), `permissions` (`JSON NOT NULL`) |
| `users` | Auth / Users | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `role_id` (`FK roles.id`), `name` (`VARCHAR(150)`), `email` (`VARCHAR(254) UNIQUE`), `password_hash` (`VARCHAR(255)`), `phone` (`VARCHAR(20)`), `address` (`LONGTEXT NULL`), `business_name` (`VARCHAR(200) NULL`), `status` (`VARCHAR(20)`), `linked_distributor_id` (`FK distributors.id NULL`), `linked_retailer_id` (`FK retailers.id NULL`) |
| `territories` | Masters | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `name` (`VARCHAR(120)`), `region` (`VARCHAR(100)`), `city` (`VARCHAR(100)`), unique `(company_id, name)` |
| `distributors` | Masters | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `territory_id` (`FK territories.id`), `code` (`VARCHAR(40)`), `name` (`VARCHAR(200)`), `gst_no` (`VARCHAR(30)`), `address` (`LONGTEXT`), `contact_person` (`VARCHAR(150)`), `phone` (`VARCHAR(20)`), `credit_limit` (`DECIMAL(12,2)`), `status` (`VARCHAR(20)`), unique `(company_id, code)` |
| `beats` | Masters | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `salesman_id` (`FK users.id`), `name` (`VARCHAR(150)`), `route` (`VARCHAR(255)`) |
| `retailers` | Masters | Via `distributor_id` | `id` (`INT PK`), `distributor_id` (`FK distributors.id`), `beat_id` (`FK beats.id`), `name`, `gst_no`, `type`, `address`, `phone`, `credit_limit`, `status` |
| `categories` | Catalog | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `name` (`VARCHAR(120)`), `brand_id`, unique `(company_id, name)` |
| `products` | Catalog | `company_id` | `id` (`INT PK`), `company_id` (`FK companies.id`), `category_id` (`FK categories.id`), `sku`, `name`, `hsn`, `unit`, `pack_size`, `mrp`, `pts`, `ptr`, `tax_rate`, `reorder_level`, `status`, unique `(company_id, sku)` |
| `warehouses` | Inventory | Via `distributor_id` | `id` (`INT PK`), `distributor_id` (`FK distributors.id`), `name`, `location` |
| `batches` | Inventory | Via `warehouse_id` | `id` (`INT PK`), `warehouse_id` (`FK warehouses.id`), `product_id` (`FK products.id`), `batch_no`, `expiry` (`DATE`), `qty` (`INT UNSIGNED`) |
| `schemes`, `scheme_products` | Schemes | `company_id` | `schemes(id, company_id, name, type, start, end, rule_json JSON, status)` + `scheme_products(id BIGINT PK, scheme_id, product_id)` |
| `orders`, `order_items` | Orders | `company_id` | `orders(id, company_id, order_no, type, distributor_id, retailer_id NULL, created_by_user_id, date, status, subtotal, discount_total, tax_total, total, scheme_applied_name, notes)` + `order_items(id, order_id, product_id, qty, free_qty, rate, discount, tax)` |
| `invoices` | Finance | `company_id` | `id`, `company_id`, `order_id` (`FK orders.id`), `order_type`, `distributor_id`, `retailer_id NULL`, `party_name`, `invoice_no`, `date`, `due_date`, `subtotal`, `discount_total`, `tax_total`, `total`, `paid_amount`, `status`, unique `(company_id, invoice_no)` |
| `payments` | Finance | Via `invoice_id` | `id`, `invoice_id` (`FK invoices.id`), `mode`, `amount`, `date`, `ref_no`, `recorded_by_user_id` (`FK users.id`) |
| `dispatches` | Delivery | Via `order_id` | `id`, `order_id` (`FK orders.id`), `invoice_id` (`FK invoices.id`), `driver_id NULL` (`FK users.id`), `retailer_name`, `address`, `phone`, `vehicle`, `status`, `pod_note`, `delivered_at NULL` |
| `claims`, `credit_notes` | Claims | Via `distributor_id` / `company_id` | `claims(id, distributor_id, type, amount, date, status, reason, proof)` + `credit_notes(id, company_id, note_no, invoice_id NULL, claim_id NULL, distributor_id, party_name, amount, date, reason)` |
| `distributor_inventory` | Transfers | Via `distributor_id` | `id`, `distributor_id`, `product_id`, `source_warehouse_id NULL`, `original_batch_no`, `warehouse_batch_no`, `source_distributor_batch_no`, `distributor_batch_no`, `quantity_*` counters, `reserved_quantity`, `available_quantity`, `expiry_date`, `stock_status`, unique `(distributor_id, product_id, distributor_batch_no)` |
| `distributor_demands` | Transfers | Via `distributor_id` | `id`, `distributor_id`, `product_id`, `required_quantity`, `fulfilled_quantity`, `remaining_quantity`, `priority`, `demand_status`, `requested_date`, `required_by_date NULL`, `created_by_user_id`, `updated_by_user_id NULL` |
| `distributor_transfers`, `distributor_transfer_logs` | Transfers | Via `from_distributor_id` | Transfer workflow state machine (`REQUESTED`, `APPROVED`, `COMPLETED`, `REJECTED`, `CANCELLED`), batch lineage, and atomic audit logs (`previous_*`, `new_*`) |
| `audit_logs` | Compliance | `company_id` | `id`, `company_id`, `date`, `user_id NULL`, `user_name`, `role_name`, `action`, `details`, `created_at` |

---

## 4. Migration Hygiene

Django framework apps (`contenttypes`, `auth`) are kept minimal (`django_migrations`, `django_content_type`, `auth_permission`). `django.contrib.admin`, `django.contrib.sessions`, and `last_login` are intentionally excluded. All DMS tables are managed through versioned Django migrations:

- `accounts/migrations/0001_initial.py` (`roles`, `users`)
- `accounts/migrations/0002_company_user_company.py` (`companies`, `users.company_id`)
- `dms/migrations/0001_initial.py` (all 21 DMS business & transfer tables)
- `accounts/migrations/0003_user_linked_distributor_user_linked_retailer.py` (`linked_distributor_id`, `linked_retailer_id`)
