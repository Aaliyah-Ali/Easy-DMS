/**
 * Core database schema aligned EXACTLY to the DMS Project Handbook (Pages 8-9 ER Diagram).
 * Field names use snake_case so teammates can connect PostgreSQL / MySQL + REST APIs
 * directly without mapping headaches.
 *
 * Future Multi-Silo Ready:
 * - Shared master entities (users, roles, territories, products) include optional `silo_id`
 *   so 3 additional systems (silos) can share the same database later.
 */

export type RoleName =
  | 'super_admin'
  | 'company_manager'
  | 'distributor'
  | 'salesman'
  | 'retailer'
  | 'accountant'
  | 'delivery_staff';

export type Permission =
  | 'users:manage'
  | 'roles:view'
  | 'distributors:view'
  | 'distributors:approve'
  | 'retailers:view'
  | 'retailers:manage'
  | 'products:view'
  | 'products:manage'
  | 'orders:primary_create'
  | 'orders:primary_approve'
  | 'orders:secondary_create'
  | 'orders:secondary_manage'
  | 'stock:view'
  | 'stock:manage'
  | 'invoices:view'
  | 'invoices:create'
  | 'payments:record'
  | 'schemes:view'
  | 'schemes:manage'
  | 'claims:create'
  | 'claims:approve'
  | 'credit_notes:view'
  | 'dispatches:view'
  | 'dispatches:update'
  | 'reports:view'
  | 'settings:manage';

export type TabId =
  | 'home'
  | 'users'
  | 'distributors'
  | 'products'
  | 'primary_orders'
  | 'secondary_orders'
  | 'stock'
  | 'retailers'
  | 'bills_payments'
  | 'credit_notes'
  | 'offers_claims'
  | 'deliveries'
  | 'reports'
  | 'settings'
  | 'scanner';

export type EntityStatus = 'Active' | 'Pending' | 'Suspended' | 'Blocked' | 'Inactive';

export type OrderType = 'P' | 'S'; // P = Primary (Company -> Distributor), S = Secondary (Distributor -> Retailer)

export type OrderStatus =
  | 'Draft'
  | 'Submitted'
  | 'Approved'
  | 'Dispatched'
  | 'Received'
  | 'Delivered'
  | 'Rejected'
  | 'Cancelled';

export type InvoiceStatus = 'Unpaid' | 'Partial' | 'Paid';

export type PaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';

export type ClaimType = 'Damaged' | 'Expired' | 'Scheme' | 'Freight';

export type ClaimStatus = 'Pending' | 'Approved' | 'Rejected';

export type DispatchStatus = 'Ready' | 'Out for Delivery' | 'Delivered' | 'Failed';

// ─── ER Diagram Tables ───────────────────────────────────────────────────────

export interface Role {
  id: RoleName;
  name: string;
  short_label: string;
  description: string;
  permissions: Permission[];
}

export interface CompanyProfile {
  id: string;
  name: string;
  code: string;
  gst_no: string;
  address: string;
  phone: string;
  invoice_prefix: string;
  order_prefix: string;
  default_credit_days: number;
  status: 'active' | 'inactive';
}

export interface User {
  id: string;
  company_id?: string;
  name: string;
  email: string;
  phone: string;
  password_hash: string; // Demo only — backend hashes with Argon2
  role_id: RoleName;
  linked_entity_id: string | null; // distributor_id or retailer_id when applicable
  status: 'Active' | 'Inactive';
  silo_id?: string;
}

export interface Territory {
  id: string;
  name: string;
  region: string;
  city?: string;
}

export interface Distributor {
  id: string;
  code: string;
  name: string;
  gst_no: string;
  territory_id: string;
  address: string;
  contact_person: string;
  phone: string;
  credit_limit: number;
  status: 'Pending' | 'Active' | 'Suspended' | 'Blocked';
}

export interface Beat {
  id: string;
  salesman_id: string;
  name: string;
  route: string;
}

export interface Retailer {
  id: string;
  name: string;
  gst_no: string;
  type:
    | 'Chemist'
    | 'Kirana'
    | 'Supermarket'
    | 'Clinic'
    | 'Pharmacy'
    | 'General Store'
    | 'Hospital Store'
    | 'Wholesale';
  distributor_id: string;
  beat_id: string;
  address: string;
  phone: string;
  credit_limit: number;
  status: 'Active' | 'Blocked';
}

export interface Category {
  id: string;
  name: string;
  brand_id: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category_id: string;
  hsn: string;
  unit: string;
  pack_size: string;
  mrp: number;
  pts: number; // Price to Stockist / Distributor (Primary order rate)
  ptr: number; // Price to Retailer (Secondary order rate)
  tax_rate: number; // GST % (e.g. 5, 12, 18)
  reorder_level: number;
  status: 'Active' | 'Inactive';
  silo_id?: string;
}

export interface Warehouse {
  id: string;
  distributor_id: string;
  name: string;
  location: string;
}

export interface Batch {
  id: string;
  product_id: string;
  warehouse_id: string;
  batch_no: string;
  expiry: string; // YYYY-MM-DD
  qty: number;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  qty: number;
  free_qty: number;
  rate: number;
  discount: number; // Rupee amount
  tax: number; // Rupee GST amount
}

export interface Order {
  id: string;
  order_no: string;
  type: OrderType;
  from_id: string; // Distributor ID (for P) or Retailer ID (for S)
  to_id: string; // 'COMPANY' (for P) or Distributor ID (for S)
  created_by_user_id: string;
  date: string; // YYYY-MM-DD
  status: OrderStatus;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  total: number;
  scheme_applied_name?: string;
  notes?: string;
  items: OrderItem[];
}

export interface Invoice {
  id: string;
  order_id: string;
  order_type: OrderType;
  party_id: string; // Distributor ID (for P) or Retailer ID (for S)
  party_name: string;
  invoice_no: string;
  date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  subtotal: number;
  discount_total: number;
  tax_total: number; // Split equally into CGST + SGST for display
  total: number;
  paid_amount: number;
  status: InvoiceStatus;
}

export interface Payment {
  id: string;
  invoice_id: string;
  mode: PaymentMode;
  amount: number;
  date: string; // YYYY-MM-DD
  ref_no: string;
  recorded_by_user_id: string;
}

export interface Scheme {
  id: string;
  name: string;
  type: 'PERCENT_DISCOUNT' | 'FREE_GOODS';
  start: string;
  end: string;
  product_ids: string[];
  rule_json: {
    min_qty: number;
    discount_percent?: number;
    buy_qty?: number;
    free_qty?: number;
  };
  status: 'Active' | 'Inactive';
}

export interface Claim {
  id: string;
  distributor_id: string;
  type: ClaimType;
  amount: number;
  date: string;
  status: ClaimStatus;
  reason: string;
  proof: string; // Filename or reference text
}

export interface CreditNote {
  id: string;
  note_no: string;
  invoice_id: string | null;
  claim_id: string | null;
  party_id: string;
  party_name: string;
  amount: number;
  date: string;
  reason: string;
}

export interface Dispatch {
  id: string;
  order_id: string;
  order_no?: string;
  invoice_id: string;
  invoice_no?: string;
  invoice_total?: number;
  retailer_name: string;
  address: string;
  phone: string;
  driver_id: string;
  vehicle: string;
  status: DispatchStatus;
  pod_note?: string; // Receiver name / OTP / note
  delivered_at?: string;
  items_summary?: {
    item_id: string;
    product_id: string;
    product_name: string;
    product_sku: string;
    qty: number;
    free_qty: number;
  }[];
}

export interface AuditLog {
  id: string;
  date: string;
  user_name: string;
  role_id: RoleName;
  action: string;
  details: string;
}

export interface CompanySettings {
  company_name: string;
  gst_no: string;
  address: string;
  phone: string;
  invoice_prefix: string;
  order_prefix: string;
  default_credit_days: number;
}

/** Placeholder slots so the 3 future silos can plug into the same shared DB later */
export interface SiloConnection {
  id: string;
  name: string;
  purpose: string;
  shared_tables: string[];
  status: 'Connected' | 'Planned';
}

export interface DistributorInventoryItem {
  id: string;
  distributor_id: string;
  distributor_name: string;
  distributor_code: string;
  region: string;
  city: string;
  territory_name: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  source_warehouse_id: string | null;
  original_batch_no: string;
  warehouse_batch_no: string;
  source_distributor_batch_no: string;
  distributor_batch_no: string;
  quantity_received: number;
  quantity_sold: number;
  quantity_transferred_in: number;
  quantity_transferred_out: number;
  quantity_damaged: number;
  quantity_returned: number;
  reserved_quantity: number;
  available_quantity: number;
  expiry_date: string;
  stock_status: 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

export interface DistributorDemandItem {
  id: string;
  distributor_id: string;
  distributor_name: string;
  distributor_code: string;
  region: string;
  city: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  required_quantity: number;
  fulfilled_quantity: number;
  remaining_quantity: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  demand_status: 'OPEN' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED';
  requested_date: string;
  required_by_date: string | null;
}

export interface DistributorTransferItem {
  id: string;
  from_distributor_id: string;
  from_distributor_name: string;
  from_distributor_code: string;
  to_distributor_id: string;
  to_distributor_name: string;
  to_distributor_code: string;
  demand_id: string | null;
  product_id: string;
  product_name: string;
  product_sku: string;
  source_inventory_id: string;
  destination_inventory_id: string | null;
  original_batch_no: string;
  source_distributor_batch: string;
  destination_distributor_batch: string;
  requested_quantity: number;
  available_quantity: number;
  transfer_quantity: number;
  remaining_demand: number;
  transfer_status: 'REQUESTED' | 'APPROVED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';
  requested_date: string;
  approved_date: string | null;
  completed_date: string | null;
  remarks: string;
}

export interface DistributorTransferLogItem {
  id: string;
  transfer_id: string;
  action: string;
  from_distributor_id: string;
  from_distributor_code: string;
  to_distributor_id: string;
  to_distributor_code: string;
  product_id: string;
  product_sku: string;
  batch_no: string;
  quantity: number;
  previous_source_quantity: number;
  new_source_quantity: number;
  previous_destination_quantity: number;
  new_destination_quantity: number;
  action_by_name: string;
  action_date: string;
  remarks: string;
}

/** Complete normalized DMS store (mirrors the MySQL DB & offline demo store) */
export interface DmsDatabase {
  company?: CompanyProfile | null;
  settings: CompanySettings;
  silos: SiloConnection[];
  territories: Territory[];
  users: User[];
  distributors: Distributor[];
  beats: Beat[];
  retailers: Retailer[];
  categories: Category[];
  products: Product[];
  warehouses: Warehouse[];
  batches: Batch[];
  orders: Order[];
  invoices: Invoice[];
  payments: Payment[];
  schemes: Scheme[];
  claims: Claim[];
  credit_notes: CreditNote[];
  dispatches: Dispatch[];
  audit_logs: AuditLog[];
  distributor_inventory?: DistributorInventoryItem[];
  distributor_demands?: DistributorDemandItem[];
  distributor_transfers?: DistributorTransferItem[];
  distributor_transfer_logs?: DistributorTransferLogItem[];
}
