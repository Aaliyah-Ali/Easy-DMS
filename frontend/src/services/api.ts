import type {
  CompanyProfile,
  DistributorInventoryItem,
  DmsDatabase,
  Permission,
  RoleName,
  User,
} from '../types/schema';
import { SILO_CONNECTIONS } from '../config/silos';

/**
 * Easy DMS API Client — 100% Backend + PostgreSQL (Supabase) Driven.
 * Zero localStorage / sessionStorage usage:
 * - Short-lived JWT access token is stored strictly in JS memory.
 * - Long-lived refresh token lives strictly in an HttpOnly cookie managed by Django.
 */
function resolveBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'http://localhost:8000/api';
    }
    // Production default: same-origin `/api` proxy (configured in netlify.toml)
    return '/api';
  }
  return 'http://localhost:8000/api';
}

export const API_CONFIG = {
  USE_REMOTE_API: true,
  BASE_URL: resolveBaseUrl(),
};

export interface AuthTokens {
  access: string;
  refresh?: string;
}

export interface ApiRolePayload {
  id: number;
  name: string;
  permissions: Record<string, boolean> | string[];
}

export interface ApiUserPayload {
  id: number;
  company_id: number;
  company?: {
    id: number;
    name: string;
    code: string;
    gst_no: string;
    address: string | null;
    phone: string;
    invoice_prefix: string;
    order_prefix: string;
    default_credit_days: number;
    status: 'active' | 'inactive';
  };
  name: string;
  email: string;
  phone: string;
  address: string | null;
  business_name: string | null;
  status: 'active' | 'inactive';
  role: ApiRolePayload;
  linked_distributor_id: number | null;
  linked_retailer_id: number | null;
  linked_entity_id: number | null;
}

const BACKEND_ROLE_NAME_TO_ID: Record<string, RoleName> = {
  'Super Admin': 'super_admin',
  'Company Manager': 'company_manager',
  Distributor: 'distributor',
  Salesman: 'salesman',
  Retailer: 'retailer',
  'Retailer (Shop)': 'retailer',
  Accountant: 'accountant',
  'Delivery Staff': 'delivery_staff',
};

export const ROLE_ID_TO_BACKEND_NAME: Record<RoleName, string> = {
  super_admin: 'Super Admin',
  company_manager: 'Company Manager',
  distributor: 'Distributor',
  salesman: 'Salesman',
  retailer: 'Retailer',
  accountant: 'Accountant',
  delivery_staff: 'Delivery Staff',
};

export function mapBackendRoleName(name: string): RoleName {
  return BACKEND_ROLE_NAME_TO_ID[name] ?? 'retailer';
}

export function normalizeBackendPermissions(raw: unknown): Permission[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Permission => typeof item === 'string');
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, allowed]) => allowed === true)
      .map(([perm]) => perm as Permission);
  }
  return [];
}

export function mapApiUserToFrontend(u: ApiUserPayload): User {
  return {
    id: String(u.id),
    company_id: String(u.company_id),
    name: u.name,
    email: u.email,
    phone: u.phone,
    password_hash: '',
    role_id: mapBackendRoleName(u.role?.name ?? ''),
    linked_entity_id: u.linked_entity_id !== null && u.linked_entity_id !== undefined ? String(u.linked_entity_id) : null,
    status: u.status === 'active' ? 'Active' : 'Inactive',
    silo_id: 'SILO-1',
  };
}

// Strict in-memory token store (immune to XSS scraping from localStorage/sessionStorage)
let inMemoryAccessToken: string | null = null;

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

function extractApiError(payload: unknown, fallback: string): string {
  if (!payload) return fallback;
  if (typeof payload === 'string') return payload;
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (typeof record.detail === 'string') return record.detail;
    for (const val of Object.values(record)) {
      if (typeof val === 'string') return val;
      if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
    }
  }
  return fallback;
}

let pendingRefreshPromise: Promise<string | null> | null = null;

export async function refreshAccessTokenApi(): Promise<string | null> {
  if (pendingRefreshPromise) return pendingRefreshPromise;
  pendingRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_CONFIG.BASE_URL}/auth/refresh/`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        clearAccessToken();
        return null;
      }
      const data = (await res.json()) as { access?: string };
      if (!data?.access) {
        clearAccessToken();
        return null;
      }
      setAccessToken(data.access);
      return data.access;
    } catch {
      return null;
    } finally {
      pendingRefreshPromise = null;
    }
  })();
  return pendingRefreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; retryOn401?: boolean } = {}
): Promise<T> {
  const { skipAuth = false, retryOn401 = true, headers, ...rest } = options;
  const reqHeaders = new Headers(headers || {});
  if (!reqHeaders.has('Content-Type') && rest.body) {
    reqHeaders.set('Content-Type', 'application/json');
  }

  const accessToken = getAccessToken();
  if (!skipAuth && accessToken) {
    reqHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const res = await fetch(`${API_CONFIG.BASE_URL}${path}`, {
    ...rest,
    credentials: 'include',
    headers: reqHeaders,
  });

  if (res.status === 401 && !skipAuth && retryOn401) {
    const refreshedAccess = await refreshAccessTokenApi();
    if (refreshedAccess) {
      return apiRequest<T>(path, { ...options, retryOn401: false });
    }
    clearAccessToken();
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    throw new Error(extractApiError(parsed, `Request failed (${res.status})`));
  }

  return parsed as T;
}

export function createEmptyRemoteDatabase(): DmsDatabase {
  return {
    company: null,
    settings: {
      company_name: 'Easy DMS',
      gst_no: '',
      address: '',
      phone: '',
      invoice_prefix: 'INV',
      order_prefix: 'ORD',
      default_credit_days: 30,
    },
    silos: SILO_CONNECTIONS,
    territories: [],
    users: [],
    distributors: [],
    beats: [],
    retailers: [],
    categories: [],
    products: [],
    warehouses: [],
    batches: [],
    orders: [],
    invoices: [],
    payments: [],
    schemes: [],
    claims: [],
    credit_notes: [],
    dispatches: [],
    audit_logs: [],
    distributor_inventory: [],
    distributor_demands: [],
    distributor_transfers: [],
    distributor_transfer_logs: [],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapBootstrapToDatabase(raw: any): DmsDatabase {
  const c = raw.company;
  const companyProfile: CompanyProfile | null = c
    ? {
        id: String(c.id),
        name: c.name,
        code: c.code,
        gst_no: c.gst_no || '',
        address: c.address || '',
        phone: c.phone || '',
        invoice_prefix: c.invoice_prefix || 'INV',
        order_prefix: c.order_prefix || 'ORD',
        default_credit_days: Number(c.default_credit_days ?? 30),
        status: c.status || 'active',
      }
    : null;

  return {
    company: companyProfile,
    settings: companyProfile
      ? {
          company_name: companyProfile.name,
          gst_no: companyProfile.gst_no,
          address: companyProfile.address,
          phone: companyProfile.phone,
          invoice_prefix: companyProfile.invoice_prefix,
          order_prefix: companyProfile.order_prefix,
          default_credit_days: companyProfile.default_credit_days,
        }
      : createEmptyRemoteDatabase().settings,
    silos: SILO_CONNECTIONS,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    territories: (raw.territories || []).map((t: any) => ({
      id: String(t.id),
      name: t.name,
      region: t.region,
      city: t.city || t.name,
    })),
    users: (raw.users || []).map(mapApiUserToFrontend),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    distributors: (raw.distributors || []).map((d: any) => ({
      id: String(d.id),
      code: d.code,
      name: d.name,
      gst_no: d.gst_no || '',
      territory_id: String(d.territory_id),
      address: d.address,
      contact_person: d.contact_person,
      phone: d.phone,
      credit_limit: Number(d.credit_limit),
      status: d.status,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    beats: (raw.beats || []).map((b: any) => ({
      id: String(b.id),
      salesman_id: String(b.salesman_id),
      name: b.name,
      route: b.route,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    retailers: (raw.retailers || []).map((r: any) => ({
      id: String(r.id),
      name: r.name,
      gst_no: r.gst_no || 'Unregistered',
      type: r.type,
      distributor_id: String(r.distributor_id),
      beat_id: String(r.beat_id),
      address: r.address,
      phone: r.phone,
      credit_limit: Number(r.credit_limit),
      status: r.status,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    categories: (raw.categories || []).map((cat: any) => ({
      id: String(cat.id),
      name: cat.name,
      brand_id: cat.brand_id || 'BR-1',
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    products: (raw.products || []).map((p: any) => ({
      id: String(p.id),
      sku: p.sku,
      name: p.name,
      category_id: String(p.category_id),
      hsn: p.hsn || '',
      unit: p.unit,
      pack_size: p.pack_size || '',
      mrp: Number(p.mrp),
      pts: Number(p.pts),
      ptr: Number(p.ptr),
      tax_rate: Number(p.tax_rate),
      reorder_level: Number(p.reorder_level),
      status: p.status,
      silo_id: 'SILO-1',
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    warehouses: (raw.warehouses || []).map((w: any) => ({
      id: String(w.id),
      distributor_id: String(w.distributor_id),
      name: w.name,
      location: w.location,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    batches: (raw.batches || []).map((b: any) => ({
      id: String(b.id),
      product_id: String(b.product_id),
      warehouse_id: String(b.warehouse_id),
      batch_no: b.batch_no,
      expiry: b.expiry,
      qty: Number(b.qty),
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    orders: (raw.orders || []).map((o: any) => ({
      id: String(o.id),
      order_no: o.order_no,
      type: o.type,
      from_id: String(o.from_id),
      to_id: String(o.to_id),
      created_by_user_id: String(o.created_by_user_id),
      date: o.date,
      status: o.status,
      subtotal: Number(o.subtotal),
      discount_total: Number(o.discount_total),
      tax_total: Number(o.tax_total),
      total: Number(o.total),
      scheme_applied_name: o.scheme_applied_name || '',
      notes: o.notes || '',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (o.items || []).map((it: any) => ({
        id: String(it.id),
        order_id: String(it.order_id),
        product_id: String(it.product_id),
        qty: Number(it.qty),
        free_qty: Number(it.free_qty),
        rate: Number(it.rate),
        discount: Number(it.discount),
        tax: Number(it.tax),
      })),
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    invoices: (raw.invoices || []).map((inv: any) => ({
      id: String(inv.id),
      order_id: String(inv.order_id),
      order_type: inv.order_type,
      party_id: String(inv.party_id),
      party_name: inv.party_name,
      invoice_no: inv.invoice_no,
      date: inv.date,
      due_date: inv.due_date,
      subtotal: Number(inv.subtotal),
      discount_total: Number(inv.discount_total),
      tax_total: Number(inv.tax_total),
      total: Number(inv.total),
      paid_amount: Number(inv.paid_amount),
      status: inv.status,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payments: (raw.payments || []).map((p: any) => ({
      id: String(p.id),
      invoice_id: String(p.invoice_id),
      mode: p.mode,
      amount: Number(p.amount),
      date: p.date,
      ref_no: p.ref_no,
      recorded_by_user_id: String(p.recorded_by_user_id),
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    schemes: (raw.schemes || []).map((s: any) => ({
      id: String(s.id),
      name: s.name,
      type: s.type,
      start: s.start,
      end: s.end,
      product_ids: (s.product_ids || []).map((pid: number) => String(pid)),
      rule_json: s.rule_json || { min_qty: 1 },
      status: s.status,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    claims: (raw.claims || []).map((cl: any) => ({
      id: String(cl.id),
      distributor_id: String(cl.distributor_id),
      type: cl.type,
      amount: Number(cl.amount),
      date: cl.date,
      status: cl.status,
      reason: cl.reason,
      proof: cl.proof || '',
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    credit_notes: (raw.credit_notes || []).map((cn: any) => ({
      id: String(cn.id),
      note_no: cn.note_no,
      invoice_id: cn.invoice_id ? String(cn.invoice_id) : null,
      claim_id: cn.claim_id ? String(cn.claim_id) : null,
      party_id: String(cn.distributor_id),
      party_name: cn.party_name,
      amount: Number(cn.amount),
      date: cn.date,
      reason: cn.reason,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    dispatches: (raw.dispatches || []).map((dp: any) => ({
      id: String(dp.id),
      order_id: String(dp.order_id),
      order_no: dp.order_no || undefined,
      invoice_id: String(dp.invoice_id),
      invoice_no: dp.invoice_no || undefined,
      invoice_total: dp.invoice_total != null ? Number(dp.invoice_total) : undefined,
      retailer_name: dp.retailer_name,
      address: dp.address,
      phone: dp.phone,
      driver_id: dp.driver_id ? String(dp.driver_id) : '',
      vehicle: dp.vehicle || '',
      status: dp.status,
      pod_note: dp.pod_note || '',
      delivered_at: dp.delivered_at || undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items_summary: Array.isArray(dp.items_summary)
        ? dp.items_summary.map((it: any) => ({
            item_id: String(it.item_id),
            product_id: String(it.product_id),
            product_name: it.product_name,
            product_sku: it.product_sku,
            qty: Number(it.qty),
            free_qty: Number(it.free_qty || 0),
          }))
        : undefined,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    audit_logs: (raw.audit_logs || []).map((al: any) => ({
      id: String(al.id),
      date: al.date,
      user_name: al.user_name,
      role_id: mapBackendRoleName(al.role_name),
      action: al.action,
      details: al.details,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    distributor_inventory: (raw.distributor_inventory || []).map((row: any) => ({
      ...row,
      id: String(row.id),
      distributor_id: String(row.distributor_id),
      product_id: String(row.product_id),
      source_warehouse_id: row.source_warehouse_id ? String(row.source_warehouse_id) : null,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    distributor_demands: (raw.distributor_demands || []).map((row: any) => ({
      ...row,
      id: String(row.id),
      distributor_id: String(row.distributor_id),
      product_id: String(row.product_id),
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    distributor_transfers: (raw.distributor_transfers || []).map((row: any) => ({
      ...row,
      id: String(row.id),
      from_distributor_id: String(row.from_distributor_id),
      to_distributor_id: String(row.to_distributor_id),
      demand_id: row.demand_id ? String(row.demand_id) : null,
      product_id: String(row.product_id),
      source_inventory_id: String(row.source_inventory_id),
      destination_inventory_id: row.destination_inventory_id ? String(row.destination_inventory_id) : null,
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    distributor_transfer_logs: (raw.distributor_transfer_logs || []).map((row: any) => ({
      ...row,
      id: String(row.id),
      transfer_id: String(row.transfer_id),
      from_distributor_id: String(row.from_distributor_id),
      to_distributor_id: String(row.to_distributor_id),
      product_id: String(row.product_id),
    })),
  };
}

export async function registerCompanyApi(payload: {
  company_name: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  address?: string;
  gst_no?: string;
}) {
  return apiRequest<{
    access: string;
    user: ApiUserPayload;
  }>('/auth/register-company/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify(payload),
  });
}

export async function loginApi(email: string, password: string) {
  return apiRequest<{
    access: string;
    user: ApiUserPayload;
  }>('/auth/login/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ email, password }),
  });
}

export async function logoutApi() {
  return apiRequest<{ detail: string }>('/auth/logout/', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function changePasswordApi(currentPassword: string, newPassword: string) {
  return apiRequest<{ detail: string }>('/auth/change-password/', {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
}

export async function forgotPasswordApi(email: string) {
  return apiRequest<{ detail: string }>('/auth/forgot-password/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordConfirmApi(payload: {
  uidb64: string;
  token: string;
  new_password: string;
}) {
  return apiRequest<{ detail: string }>('/auth/reset-password-confirm/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify(payload),
  });
}

export async function fetchMeApi() {
  return apiRequest<ApiUserPayload>('/auth/me/');
}

export async function fetchRolesApi() {
  return apiRequest<ApiRolePayload[]>('/auth/roles/');
}

export async function fetchBootstrapApi() {
  const raw = await apiRequest<Record<string, unknown>>('/dms/bootstrap/');
  return mapBootstrapToDatabase(raw);
}

export async function fetchStockBoardApi(productId?: string, distributorId?: string): Promise<DistributorInventoryItem[]> {
  const params = new URLSearchParams();
  if (productId) params.set('product_id', productId);
  if (distributorId) params.set('distributor_id', distributorId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = await apiRequest<any[]>(`/dms/transfers/stock-board/${qs}`);
  return rows.map((r) => ({
    ...r,
    id: String(r.id),
    distributor_id: String(r.distributor_id),
    product_id: String(r.product_id),
    source_warehouse_id: r.source_warehouse_id ? String(r.source_warehouse_id) : null,
  }));
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatMoney(amount: number): string {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function daysBetween(fromISO: string, toISO: string = todayISO()): number {
  const a = new Date(fromISO + 'T00:00:00').getTime();
  const b = new Date(toISO + 'T00:00:00').getTime();
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

export function exportCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
