import type { SiloConnection } from '../types/schema';

export const SILO_CONNECTIONS: SiloConnection[] = [
  {
    id: 'SILO-1',
    name: 'Silo 1 — Distributor System (This App)',
    purpose: 'Orders, stock, billing, shops, payments, claims & delivery',
    shared_tables: ['users', 'roles', 'products', 'territories'],
    status: 'Connected',
  },
  {
    id: 'SILO-2',
    name: 'Silo 2 — Manufacturing / Factory ERP',
    purpose: 'Future slot: raw materials, production batches & factory stock',
    shared_tables: ['products', 'batches', 'warehouses'],
    status: 'Planned',
  },
  {
    id: 'SILO-3',
    name: 'Silo 3 — Customer / Retail Storefront',
    purpose: 'Future slot: online ordering portal & customer loyalty',
    shared_tables: ['users', 'retailers', 'products', 'orders'],
    status: 'Planned',
  },
  {
    id: 'SILO-4',
    name: 'Silo 4 — Central Finance & HR',
    purpose: 'Future slot: GST filing, bank reconciliation & payroll',
    shared_tables: ['invoices', 'payments', 'credit_notes', 'users'],
    status: 'Planned',
  },
];
