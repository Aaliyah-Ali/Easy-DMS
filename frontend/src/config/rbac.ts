import type { Permission, Role, RoleName, TabId } from '../types/schema';

/**
 * Single Source of Truth for RBAC (matching PDF Page 2: 7 User Roles).
 * When the backend is built, serve this exact permissions list from the `roles` table via JWT.
 */

export interface RoleMeta extends Role {
  colorBg: string;
  colorText: string;
  colorBorder: string;
  iconBg: string;
  tabs: TabId[];
}

export const ROLE_LIST: RoleMeta[] = [
  {
    id: 'super_admin',
    name: 'Super Admin',
    short_label: 'Admin',
    description: 'Manage users, roles, company settings & operations',
    colorBg: 'bg-slate-900',
    colorText: 'text-white',
    colorBorder: 'border-slate-800',
    iconBg: 'bg-slate-800 text-white',
    permissions: [
      'users:manage',
      'roles:view',
      'distributors:view',
      'distributors:approve',
      'products:view',
      'products:manage',
      'reports:view',
      'settings:manage',
    ],
    tabs: ['home', 'users', 'distributors', 'products', 'reports', 'settings', 'scanner'],
  },
  {
    id: 'company_manager',
    name: 'Company Manager',
    short_label: 'Manager',
    description: 'Approve distributors, orders, products, offers & claims',
    colorBg: 'bg-blue-700',
    colorText: 'text-white',
    colorBorder: 'border-blue-600',
    iconBg: 'bg-blue-100 text-blue-800',
    permissions: [
      'distributors:view',
      'distributors:approve',
      'products:view',
      'products:manage',
      'orders:primary_approve',
      'schemes:view',
      'schemes:manage',
      'claims:approve',
      'reports:view',
    ],
    tabs: ['home', 'distributors', 'products', 'primary_orders', 'offers_claims', 'reports', 'scanner'],
  },
  {
    id: 'distributor',
    name: 'Distributor',
    short_label: 'Distributor',
    description: 'Buy stock, bill shops, manage stock & raise claims',
    colorBg: 'bg-emerald-700',
    colorText: 'text-white',
    colorBorder: 'border-emerald-600',
    iconBg: 'bg-emerald-100 text-emerald-800',
    permissions: [
      'products:view',
      'retailers:view',
      'retailers:manage',
      'orders:primary_create',
      'orders:secondary_manage',
      'stock:view',
      'stock:manage',
      'invoices:view',
      'invoices:create',
      'payments:record',
      'schemes:view',
      'claims:create',
      'credit_notes:view',
      'dispatches:view',
    ],
    tabs: ['home', 'primary_orders', 'secondary_orders', 'stock', 'bills_payments', 'offers_claims', 'scanner'],
  },
  {
    id: 'salesman',
    name: 'Salesman',
    short_label: 'Salesman',
    description: 'Visit shops on route, take orders & collect money',
    colorBg: 'bg-amber-600',
    colorText: 'text-white',
    colorBorder: 'border-amber-500',
    iconBg: 'bg-amber-100 text-amber-800',
    permissions: [
      'products:view',
      'retailers:view',
      'retailers:manage',
      'orders:secondary_create',
      'invoices:view',
      'payments:record',
      'schemes:view',
    ],
    tabs: ['home', 'retailers', 'secondary_orders', 'bills_payments', 'scanner'],
  },
  {
    id: 'retailer',
    name: 'Retailer (Shop)',
    short_label: 'Shop Owner',
    description: 'Order items, see your bills & check balance',
    colorBg: 'bg-purple-700',
    colorText: 'text-white',
    colorBorder: 'border-purple-600',
    iconBg: 'bg-purple-100 text-purple-800',
    permissions: ['products:view', 'orders:secondary_create', 'invoices:view', 'schemes:view'],
    tabs: ['home', 'secondary_orders', 'bills_payments', 'scanner'],
  },
  {
    id: 'accountant',
    name: 'Accountant',
    short_label: 'Accounts',
    description: 'Check bills, record payments, credit notes & GST',
    colorBg: 'bg-teal-700',
    colorText: 'text-white',
    colorBorder: 'border-teal-600',
    iconBg: 'bg-teal-100 text-teal-800',
    permissions: ['invoices:view', 'payments:record', 'credit_notes:view', 'reports:view'],
    tabs: ['home', 'bills_payments', 'credit_notes', 'reports', 'scanner'],
  },
  {
    id: 'delivery_staff',
    name: 'Delivery Staff',
    short_label: 'Delivery',
    description: 'See deliveries & confirm drop-off with proof',
    colorBg: 'bg-orange-600',
    colorText: 'text-white',
    colorBorder: 'border-orange-500',
    iconBg: 'bg-orange-100 text-orange-800',
    permissions: ['dispatches:view', 'dispatches:update'],
    tabs: ['home', 'deliveries', 'scanner'],
  },
];

export const ROLES_BY_ID: Record<RoleName, RoleMeta> = ROLE_LIST.reduce(
  (acc, r) => {
    acc[r.id] = r;
    return acc;
  },
  {} as Record<RoleName, RoleMeta>
);

export const TAB_LABELS: Record<TabId, Record<RoleName | 'default', string>> = {
  home: { default: 'Home' } as Record<RoleName | 'default', string>,
  users: { default: 'Users & Roles' } as Record<RoleName | 'default', string>,
  distributors: { default: 'Distributors' } as Record<RoleName | 'default', string>,
  products: { default: 'Products & Prices' } as Record<RoleName | 'default', string>,
  primary_orders: {
    default: 'Company Orders',
    distributor: 'Buy from Company',
    company_manager: 'Company Orders',
  } as Record<RoleName | 'default', string>,
  secondary_orders: {
    default: 'Shop Orders',
    retailer: 'Order Items',
    salesman: 'Take Order',
    distributor: 'Shop Orders',
  } as Record<RoleName | 'default', string>,
  stock: { default: 'My Stock' } as Record<RoleName | 'default', string>,
  retailers: { default: 'Shops & Route' } as Record<RoleName | 'default', string>,
  bills_payments: {
    default: 'Bills & Money',
    retailer: 'My Bills & Balance',
    salesman: 'Collect Payment',
    accountant: 'Bills & Payments',
  } as Record<RoleName | 'default', string>,
  credit_notes: { default: 'Credit Notes' } as Record<RoleName | 'default', string>,
  offers_claims: {
    default: 'Offers & Claims',
    distributor: 'My Claims & Offers',
  } as Record<RoleName | 'default', string>,
  deliveries: { default: 'Deliveries' } as Record<RoleName | 'default', string>,
  reports: { default: 'Reports' } as Record<RoleName | 'default', string>,
  settings: { default: 'Settings' } as Record<RoleName | 'default', string>,
  scanner: { default: 'Barcode Scanner' } as Record<RoleName | 'default', string>,
};

export function getTabLabel(tab: TabId, role: RoleName): string {
  const entry = TAB_LABELS[tab];
  return entry[role] ?? entry.default;
}

export function hasPermission(role: RoleName, permission: Permission): boolean {
  return ROLES_BY_ID[role]?.permissions.includes(permission) ?? false;
}

export const ROLE_URL_SLUGS: Record<RoleName, string> = {
  super_admin: 'super-admin',
  company_manager: 'company-manager',
  distributor: 'distributor',
  salesman: 'salesman',
  retailer: 'retailer',
  accountant: 'accountant',
  delivery_staff: 'delivery-staff',
};

export const TAB_URL_SLUGS: Record<TabId, string> = {
  home: 'dashboard',
  users: 'users',
  distributors: 'distributors',
  products: 'products',
  primary_orders: 'primary-orders',
  secondary_orders: 'secondary-orders',
  stock: 'stock',
  retailers: 'retailers',
  bills_payments: 'bills-payments',
  credit_notes: 'credit-notes',
  offers_claims: 'offers-claims',
  deliveries: 'deliveries',
  reports: 'reports',
  settings: 'settings',
  scanner: 'scanner',
};

export const LOGIN_PATH = '/login';
export const SETUP_PATH = '/setup';
export const RESET_PASSWORD_PATH = '/reset-password';

export function isSetupPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === SETUP_PATH;
}

export function isResetPasswordPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === RESET_PASSWORD_PATH;
}

export function getTabPath(role: RoleName, tab: TabId = 'home'): string {
  return `/${ROLE_URL_SLUGS[role]}/${TAB_URL_SLUGS[tab]}`;
}

export function parseRoutePath(pathname: string): {
  isLogin: boolean;
  isRoot: boolean;
  routeRole: RoleName | null;
  routeTab: TabId | null;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') {
    return { isLogin: false, isRoot: true, routeRole: null, routeTab: null };
  }
  if (clean === LOGIN_PATH) {
    return { isLogin: true, isRoot: false, routeRole: null, routeTab: null };
  }

  const parts = clean.slice(1).split('/').filter(Boolean);
  const roleEntries = Object.entries(ROLE_URL_SLUGS) as [RoleName, string][];
  const tabEntries = Object.entries(TAB_URL_SLUGS) as [TabId, string][];

  const matchedRole = roleEntries.find(([, slug]) => slug === parts[0])?.[0] ?? null;

  if (matchedRole) {
    const tabSlug = parts[1] ?? 'dashboard';
    const matchedTab = tabEntries.find(([, slug]) => slug === tabSlug)?.[0] ?? null;
    return { isLogin: false, isRoot: false, routeRole: matchedRole, routeTab: matchedTab };
  }

  // Handle direct tab paths like /users, /settings, /stock without role prefix
  if (parts.length === 1) {
    const matchedTab = tabEntries.find(([, slug]) => slug === parts[0])?.[0] ?? null;
    return { isLogin: false, isRoot: false, routeRole: null, routeTab: matchedTab };
  }

  return { isLogin: false, isRoot: false, routeRole: null, routeTab: null };
}
