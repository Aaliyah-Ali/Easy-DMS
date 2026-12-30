import type {
  AuditLog,
  Batch,
  Category,
  CreditNote,
  Dispatch,
  Distributor,
  DmsDatabase,
  Invoice,
  Order,
  Payment,
  Product,
  Retailer,
  RoleName,
  Scheme,
  Territory,
  User,
  Warehouse,
} from '../types/schema';
import { todayISO } from '../services/api';

export type ScanBadgeStatus =
  | 'Barcode Found'
  | 'Barcode Not Registered'
  | 'Product Unavailable'
  | 'No Stock Available'
  | 'Order Not Found'
  | 'Invoice Not Found'
  | 'Already Delivered'
  | 'Unauthorized Action'
  | 'Invalid Input';

export interface DistributorStockBreakdown {
  distributor: Distributor;
  territory?: Territory;
  warehouse: Warehouse;
  batches: Batch[];
  totalQty: number;
}

export interface ProductScanData {
  kind: 'product';
  product: Product;
  category?: Category;
  matchedBy: 'sku' | 'product_id' | 'batch_no';
  matchedBatch?: Batch;
  // Distributor / Admin / Manager stock details (omitted for Retailer)
  totalAvailableQty?: number;
  batches?: Batch[];
  distributorBreakdown?: DistributorStockBreakdown[];
  // Retailer-safe availability flag
  isAvailableForOrder: boolean;
  activeSchemes: Scheme[];
  relatedPrimaryOrders?: { order: Order; distributor?: Distributor }[];
  relatedSecondaryOrders?: { order: Order; retailer?: Retailer }[];
  relatedAuditLogs?: AuditLog[];
}

export interface OrderScanData {
  kind: 'order';
  order: Order;
  partyName: string;
  partySubtext?: string;
  linkedInvoice?: Invoice;
  linkedDispatch?: Dispatch;
  itemsWithMeta: {
    itemId: string;
    product?: Product;
    qty: number;
    freeQty: number;
    rate: number;
    discount: number;
    tax: number;
    availableStock?: number;
  }[];
}

export interface InvoiceScanData {
  kind: 'invoice';
  invoice: Invoice;
  order?: Order;
  partyDetails: string;
  distributorName?: string;
  outstandingBalance: number;
  payments: Payment[];
  creditNotes: CreditNote[];
}

export interface CreditNoteScanData {
  kind: 'credit_note';
  creditNote: CreditNote;
  linkedInvoice?: Invoice;
}

export interface DispatchScanData {
  kind: 'dispatch';
  dispatch: Dispatch;
  order?: Order;
  invoice?: Invoice;
  itemsWithMeta: {
    itemId: string;
    product?: Product;
    qty: number;
    freeQty: number;
  }[];
}

export type ScanPayload =
  | ProductScanData
  | OrderScanData
  | InvoiceScanData
  | CreditNoteScanData
  | DispatchScanData;

export interface BarcodeLookupResult {
  ok: boolean;
  code: string;
  status: ScanBadgeStatus;
  reason: string;
  payload: ScanPayload | null;
}

export function normalizeBarcode(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

export function getRoleScannerConfig(role: RoleName): {
  subtitle: string;
  placeholder: string;
  supportedHint: string;
} {
  switch (role) {
    case 'super_admin':
      return {
        subtitle: 'System-wide barcode monitoring across products, registered SKUs, distributor stock and audit activity.',
        placeholder: 'Enter Product SKU, Product ID or Batch No (e.g. MED-101, PRD-1)',
        supportedHint: 'Supports Product SKU, Product ID, and Batch No (read-only monitoring).',
      };
    case 'company_manager':
      return {
        subtitle: 'Verify products, company rates and distributor primary orders before dispatch.',
        placeholder: 'Enter Product SKU/ID or Primary Order No (e.g. MED-101, PO-1001)',
        supportedHint: 'Supports Product SKU/ID and Primary Orders (PO).',
      };
    case 'distributor':
      return {
        subtitle: 'Verify incoming company stock (GRN), check batch/expiry stock and process retailer orders.',
        placeholder: 'Enter Product SKU, Batch No, PO or Shop Order (e.g. MED-101, B26-011, PO-1001, SO-2001)',
        supportedHint: 'Supports Product SKU/ID, Batch No, Primary Orders (PO) and Shop Orders (SO).',
      };
    case 'salesman':
      return {
        subtitle: 'Check distributor stock availability, view retailer order status and add items to a shop order.',
        placeholder: 'Enter Product SKU/ID or Shop Order No (e.g. MED-101, SO-2001)',
        supportedHint: 'Supports Product SKU/ID and Shop Orders (SO).',
      };
    case 'retailer':
      return {
        subtitle: 'Identify products, check shop rates & availability, add to a new order or track your own order.',
        placeholder: 'Enter Product SKU/ID or your Order No (e.g. MED-101, SO-2001)',
        supportedHint: 'Supports Product SKU/ID and your own Shop Orders.',
      };
    case 'accountant':
      return {
        subtitle: 'Verify invoices, outstanding balances, credit notes and payment history.',
        placeholder: 'Enter Invoice No, Order No or Credit Note (e.g. INV-1002, CN-501)',
        supportedHint: 'Supports Invoice No, billed Order No, and Credit Note No.',
      };
    case 'delivery_staff':
      return {
        subtitle: 'Verify assigned delivery packages, check expected items and confirm delivery proof (POD).',
        placeholder: 'Enter Assigned Order No, Dispatch ID or Bill No (e.g. SO-2000, DSP-1, INV-1002)',
        supportedHint: 'Supports assigned Order No, Dispatch ID, and Invoice No.',
      };
  }
}

export function getSampleCodesForRole(
  db: DmsDatabase,
  user: User,
  role: RoleName
): { label: string; code: string }[] {
  const samples: { label: string; code: string }[] = [];

  if (role === 'super_admin') {
    for (const p of db.products.slice(0, 3)) {
      samples.push({ label: p.name.split(' ').slice(0, 2).join(' '), code: p.sku });
    }
    if (db.batches[0]) samples.push({ label: 'Batch', code: db.batches[0].batch_no });
  } else if (role === 'company_manager') {
    for (const p of db.products.slice(0, 2)) {
      samples.push({ label: p.sku, code: p.sku });
    }
    for (const o of db.orders.filter((x) => x.type === 'P').slice(0, 2)) {
      samples.push({ label: o.order_no, code: o.order_no });
    }
  } else if (role === 'distributor') {
    if (db.products[0]) samples.push({ label: db.products[0].sku, code: db.products[0].sku });
    if (db.batches[1]) samples.push({ label: `Batch ${db.batches[1].batch_no}`, code: db.batches[1].batch_no });
    const po = db.orders.find((o) => o.type === 'P');
    if (po) samples.push({ label: po.order_no, code: po.order_no });
    const so = db.orders.find((o) => o.type === 'S');
    if (so) samples.push({ label: so.order_no, code: so.order_no });
  } else if (role === 'salesman') {
    for (const p of db.products.slice(0, 2)) {
      samples.push({ label: p.sku, code: p.sku });
    }
    const so = db.orders.find((o) => o.type === 'S');
    if (so) samples.push({ label: so.order_no, code: so.order_no });
  } else if (role === 'retailer') {
    const retId = user.linked_entity_id || 'RET-1';
    for (const p of db.products.slice(0, 2)) {
      samples.push({ label: p.sku, code: p.sku });
    }
    const myOrder = db.orders.find((o) => o.type === 'S' && o.from_id === retId);
    if (myOrder) samples.push({ label: `My ${myOrder.order_no}`, code: myOrder.order_no });
  } else if (role === 'accountant') {
    for (const inv of db.invoices.slice(0, 3)) {
      samples.push({ label: inv.invoice_no, code: inv.invoice_no });
    }
    if (db.credit_notes[0]) samples.push({ label: db.credit_notes[0].note_no, code: db.credit_notes[0].note_no });
  } else if (role === 'delivery_staff') {
    const assigned = db.dispatches.filter((d) => !d.driver_id || d.driver_id === user.id);
    for (const d of assigned.slice(0, 2)) {
      const ord = db.orders.find((o) => o.id === d.order_id);
      const inv = db.invoices.find((i) => i.id === d.invoice_id);
      const orderCode = d.order_no ?? ord?.order_no;
      const invCode = d.invoice_no ?? inv?.invoice_no;
      if (orderCode) samples.push({ label: orderCode, code: orderCode });
      if (invCode) samples.push({ label: invCode, code: invCode });
      samples.push({ label: `Dispatch #${d.id}`, code: d.id });
    }
  }

  return samples;
}

function getActiveSchemesForProduct(db: DmsDatabase, productId: string): Scheme[] {
  const today = todayISO();
  return db.schemes.filter(
    (s) =>
      s.status === 'Active' &&
      s.start <= today &&
      s.end >= today &&
      s.product_ids.includes(productId)
  );
}

function buildDistributorBreakdown(db: DmsDatabase, productId: string): DistributorStockBreakdown[] {
  const rows: DistributorStockBreakdown[] = [];
  for (const wh of db.warehouses) {
    const dist = db.distributors.find((d) => d.id === wh.distributor_id);
    if (!dist) continue;
    const ter = db.territories.find((t) => t.id === dist.territory_id);
    const batches = db.batches
      .filter((b) => b.warehouse_id === wh.id && b.product_id === productId)
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
    const totalQty = batches.reduce((s, b) => s + b.qty, 0);
    rows.push({
      distributor: dist,
      territory: ter,
      warehouse: wh,
      batches,
      totalQty,
    });
  }
  return rows;
}

export function lookupBarcodeForRole(
  db: DmsDatabase,
  user: User,
  role: RoleName,
  rawInput: string
): BarcodeLookupResult {
  const code = normalizeBarcode(rawInput);

  if (!code || code.length < 2) {
    return {
      ok: false,
      code,
      status: 'Invalid Input',
      reason: 'Please enter or scan a valid barcode, SKU, order, or invoice reference.',
      payload: null,
    };
  }

  // Locate raw matches in existing DB tables
  const matchedProductBySkuOrId = db.products.find(
    (p) => p.sku.toUpperCase() === code || p.id.toUpperCase() === code
  );
  const matchedBatch = db.batches.find(
    (b) => b.batch_no.toUpperCase() === code || b.id.toUpperCase() === code
  );
  const matchedOrder = db.orders.find(
    (o) => o.order_no.toUpperCase() === code || o.id.toUpperCase() === code
  );
  const matchedInvoice = db.invoices.find(
    (i) => i.invoice_no.toUpperCase() === code || i.id.toUpperCase() === code
  );
  const matchedCreditNote = db.credit_notes.find(
    (c) => c.note_no.toUpperCase() === code || c.id.toUpperCase() === code
  );
  const matchedDispatch = db.dispatches.find(
    (d) =>
      d.id.toUpperCase() === code ||
      (d.order_no && d.order_no.toUpperCase() === code) ||
      (d.invoice_no && d.invoice_no.toUpperCase() === code)
  );

  // ── ROLE 6: ACCOUNTANT ──────────────────────────────────────────────
  if (role === 'accountant') {
    if (matchedCreditNote) {
      const linkedInv = matchedCreditNote.invoice_id
        ? db.invoices.find((i) => i.id === matchedCreditNote.invoice_id)
        : undefined;
      return {
        ok: true,
        code,
        status: 'Barcode Found',
        reason: `Credit Note ${matchedCreditNote.note_no} verified.`,
        payload: {
          kind: 'credit_note',
          creditNote: matchedCreditNote,
          linkedInvoice: linkedInv,
        },
      };
    }

    const targetInvoice =
      matchedInvoice ??
      (matchedOrder ? db.invoices.find((i) => i.order_id === matchedOrder.id) : undefined);

    if (targetInvoice) {
      const ord = db.orders.find((o) => o.id === targetInvoice.order_id);
      const payments = db.payments.filter((p) => p.invoice_id === targetInvoice.id);
      const creditNotes = db.credit_notes.filter(
        (cn) => cn.invoice_id === targetInvoice.id || cn.party_id === targetInvoice.party_id
      );
      const distributorName =
        targetInvoice.order_type === 'S'
          ? db.distributors.find((d) => d.id === (ord?.to_id || 'DIST-1'))?.name
          : targetInvoice.party_name;

      return {
        ok: true,
        code,
        status: 'Barcode Found',
        reason: `Invoice ${targetInvoice.invoice_no} found (${targetInvoice.status}).`,
        payload: {
          kind: 'invoice',
          invoice: targetInvoice,
          order: ord,
          partyDetails:
            targetInvoice.order_type === 'P'
              ? `Distributor: ${targetInvoice.party_name}`
              : `Retailer: ${targetInvoice.party_name}`,
          distributorName,
          outstandingBalance: Math.max(0, targetInvoice.total - targetInvoice.paid_amount),
          payments,
          creditNotes,
        },
      };
    }

    if (matchedOrder && !targetInvoice) {
      return {
        ok: false,
        code,
        status: 'Invoice Not Found',
        reason: `Order ${matchedOrder.order_no} has not been billed yet (no invoice generated).`,
        payload: null,
      };
    }

    if (matchedProductBySkuOrId || matchedBatch || matchedDispatch) {
      return {
        ok: false,
        code,
        status: 'Unauthorized Action',
        reason: 'Accountant scanner is restricted to Invoices, billed Orders, and Credit Notes.',
        payload: null,
      };
    }

    return {
      ok: false,
      code,
      status: 'Invoice Not Found',
      reason: `No invoice or credit note found for "${code}".`,
      payload: null,
    };
  }

  // ── ROLE 7: DELIVERY STAFF ──────────────────────────────────────────
  if (role === 'delivery_staff') {
    let targetDispatch = matchedDispatch;
    if (!targetDispatch && matchedOrder) {
      targetDispatch = db.dispatches.find((d) => d.order_id === matchedOrder.id);
    }
    if (!targetDispatch && matchedInvoice) {
      targetDispatch = db.dispatches.find((d) => d.invoice_id === matchedInvoice.id);
    }

    if (targetDispatch) {
      if (targetDispatch.driver_id && targetDispatch.driver_id !== user.id) {
        return {
          ok: false,
          code,
          status: 'Unauthorized Action',
          reason: 'This delivery is not assigned to your account.',
          payload: null,
        };
      }
      const order = db.orders.find((o) => o.id === targetDispatch.order_id);
      const invoice = db.invoices.find((i) => i.id === targetDispatch.invoice_id);
      const itemsWithMeta = order
        ? order.items.map((item) => ({
            itemId: item.id,
            product: db.products.find((p) => p.id === item.product_id),
            qty: item.qty,
            freeQty: item.free_qty,
          }))
        : (targetDispatch.items_summary ?? []).map((it) => ({
            itemId: it.item_id,
            product: {
              id: it.product_id,
              sku: it.product_sku,
              name: it.product_name,
              hsn: '',
              unit: 'Units',
              pack_size: '',
              category_id: '',
              mrp: 0,
              pts: 0,
              ptr: 0,
              tax_rate: 0,
              reorder_level: 0,
              status: 'Active' as const,
            },
            qty: it.qty,
            freeQty: it.free_qty,
          }));
      const alreadyDone = targetDispatch.status === 'Delivered';
      const orderLabel = targetDispatch.order_no ?? order?.order_no ?? targetDispatch.order_id;
      return {
        ok: true,
        code,
        status: alreadyDone ? 'Already Delivered' : 'Barcode Found',
        reason: alreadyDone
          ? `Order ${orderLabel} was already delivered.`
          : `Assigned delivery ${orderLabel} verified.`,
        payload: {
          kind: 'dispatch',
          dispatch: targetDispatch,
          order,
          invoice,
          itemsWithMeta,
        },
      };
    }

    if (matchedOrder || matchedInvoice) {
      return {
        ok: false,
        code,
        status: 'Unauthorized Action',
        reason: 'This order/invoice has no delivery assigned to you.',
        payload: null,
      };
    }

    if (matchedProductBySkuOrId || matchedBatch || matchedCreditNote) {
      return {
        ok: false,
        code,
        status: 'Unauthorized Action',
        reason: 'Delivery Staff can only scan assigned order, dispatch, or package barcodes.',
        payload: null,
      };
    }

    return {
      ok: false,
      code,
      status: 'Order Not Found',
      reason: `No assigned delivery or order found for "${code}".`,
      payload: null,
    };
  }

  // ── PRODUCT RESOLUTION FOR REMAINING 5 ROLES ────────────────────────
  const resolvedProduct =
    matchedProductBySkuOrId ??
    (matchedBatch ? db.products.find((p) => p.id === matchedBatch.product_id) : undefined);

  // Retailer must not resolve internal batch barcodes directly
  if (role === 'retailer' && !matchedProductBySkuOrId && matchedBatch) {
    return {
      ok: false,
      code,
      status: 'Unauthorized Action',
      reason: 'Retailers cannot access internal distributor batch codes.',
      payload: null,
    };
  }

  if (resolvedProduct) {
    const matchedBy: ProductScanData['matchedBy'] = matchedProductBySkuOrId
      ? matchedProductBySkuOrId.sku.toUpperCase() === code
        ? 'sku'
        : 'product_id'
      : 'batch_no';

    const category = db.categories.find((c) => c.id === resolvedProduct.category_id);
    const activeSchemes = getActiveSchemesForProduct(db, resolvedProduct.id);
    const assignedDistId = user.linked_entity_id || 'DIST-1';

    // Retailer gets strictly scoped product view (no internal warehouse/batch counts)
    if (role === 'retailer') {
      const totalStock = db.batches
        .filter((b) => b.product_id === resolvedProduct.id)
        .reduce((s, b) => s + b.qty, 0);
      const isInactive = resolvedProduct.status !== 'Active';
      const status: ScanBadgeStatus = isInactive
        ? 'Product Unavailable'
        : totalStock <= 0
          ? 'No Stock Available'
          : 'Barcode Found';

      return {
        ok: true,
        code,
        status,
        reason:
          status === 'Product Unavailable'
            ? `${resolvedProduct.name} is currently inactive.`
            : status === 'No Stock Available'
              ? `${resolvedProduct.name} is currently out of stock.`
              : `${resolvedProduct.name} is available for ordering.`,
        payload: {
          kind: 'product',
          product: resolvedProduct,
          category,
          matchedBy,
          isAvailableForOrder: !isInactive && totalStock > 0,
          activeSchemes,
        },
      };
    }

    // Distributor / Salesman / Company Manager / Super Admin
    const distWhIds = new Set(
      db.warehouses
        .filter((w) => role === 'super_admin' || role === 'company_manager' || w.distributor_id === assignedDistId)
        .map((w) => w.id)
    );
    const scopedBatches = db.batches
      .filter((b) => b.product_id === resolvedProduct.id && distWhIds.has(b.warehouse_id))
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
    const totalAvailableQty = scopedBatches.reduce((s, b) => s + b.qty, 0);

    const isInactive = resolvedProduct.status !== 'Active';
    const status: ScanBadgeStatus = isInactive
      ? 'Product Unavailable'
      : totalAvailableQty <= 0
        ? 'No Stock Available'
        : 'Barcode Found';

    const relatedPrimaryOrders =
      role === 'company_manager' || role === 'distributor' || role === 'salesman'
        ? db.orders
            .filter(
              (o) =>
                o.type === 'P' &&
                o.items.some((i) => i.product_id === resolvedProduct.id) &&
                (role === 'company_manager' || o.from_id === assignedDistId)
            )
            .map((o) => ({
              order: o,
              distributor: db.distributors.find((d) => d.id === o.from_id),
            }))
        : undefined;

    const relatedSecondaryOrders =
      role === 'distributor' || role === 'salesman'
        ? db.orders
            .filter(
              (o) =>
                o.type === 'S' &&
                o.to_id === assignedDistId &&
                o.items.some((i) => i.product_id === resolvedProduct.id)
            )
            .map((o) => ({
              order: o,
              retailer: db.retailers.find((r) => r.id === o.from_id),
            }))
        : undefined;

    const relatedAuditLogs =
      role === 'super_admin'
        ? db.audit_logs.filter(
            (l) =>
              l.details.toLowerCase().includes(resolvedProduct.name.toLowerCase()) ||
              l.details.toUpperCase().includes(resolvedProduct.sku.toUpperCase()) ||
              l.details.toUpperCase().includes(resolvedProduct.id.toUpperCase()) ||
              l.action.toLowerCase().includes('stock') ||
              l.action.toLowerCase().includes('order')
          )
        : undefined;

    return {
      ok: true,
      code,
      status,
      reason:
        status === 'Product Unavailable'
          ? `${resolvedProduct.name} is inactive.`
          : status === 'No Stock Available'
            ? `${resolvedProduct.name} has 0 stock available.`
            : `${resolvedProduct.name} verified (${totalAvailableQty} ${resolvedProduct.unit} available).`,
      payload: {
        kind: 'product',
        product: resolvedProduct,
        category,
        matchedBy,
        matchedBatch: matchedBatch && distWhIds.has(matchedBatch.warehouse_id) ? matchedBatch : undefined,
        totalAvailableQty,
        batches: role === 'salesman' ? undefined : scopedBatches,
        distributorBreakdown:
          role === 'super_admin' || role === 'company_manager'
            ? buildDistributorBreakdown(db, resolvedProduct.id)
            : undefined,
        isAvailableForOrder: !isInactive && totalAvailableQty > 0,
        activeSchemes,
        relatedPrimaryOrders,
        relatedSecondaryOrders,
        relatedAuditLogs,
      },
    };
  }

  // ── ORDER RESOLUTION FOR SUPER ADMIN / MANAGER / DISTRIBUTOR / SALESMAN / RETAILER ──
  const orderFromInvoice =
    matchedInvoice && role === 'retailer'
      ? db.orders.find((o) => o.id === matchedInvoice.order_id)
      : undefined;
  const targetOrder = matchedOrder ?? orderFromInvoice;

  if (targetOrder) {
    // Enforce strict role permissions on orders
    if (role === 'super_admin') {
      return {
        ok: false,
        code,
        status: 'Unauthorized Action',
        reason: 'Super Admin scanner monitors product barcodes and cross-distributor stock.',
        payload: null,
      };
    }

    if (role === 'company_manager' && targetOrder.type !== 'P') {
      return {
        ok: false,
        code,
        status: 'Unauthorized Action',
        reason: 'Company Manager can only verify Primary (Company-to-Distributor) orders.',
        payload: null,
      };
    }

    const assignedDistId = user.linked_entity_id || 'DIST-1';
    if (role === 'distributor') {
      const ownsPrimary = targetOrder.type === 'P' && targetOrder.from_id === assignedDistId;
      const ownsSecondary = targetOrder.type === 'S' && targetOrder.to_id === assignedDistId;
      if (!ownsPrimary && !ownsSecondary) {
        return {
          ok: false,
          code,
          status: 'Unauthorized Action',
          reason: 'This order does not belong to your distributor account.',
          payload: null,
        };
      }
    }

    if (role === 'salesman') {
      if (targetOrder.type !== 'S' || targetOrder.to_id !== assignedDistId) {
        return {
          ok: false,
          code,
          status: 'Unauthorized Action',
          reason: 'Salesman can only view retailer orders for their assigned distributor.',
          payload: null,
        };
      }
    }

    if (role === 'retailer') {
      const myRetailerId = user.linked_entity_id || 'RET-1';
      if (targetOrder.type !== 'S' || targetOrder.from_id !== myRetailerId) {
        return {
          ok: false,
          code,
          status: 'Unauthorized Action',
          reason: 'You can only track orders belonging to your own shop.',
          payload: null,
        };
      }
    }

    const dist =
      targetOrder.type === 'P'
        ? db.distributors.find((d) => d.id === targetOrder.from_id)
        : db.distributors.find((d) => d.id === targetOrder.to_id);
    const ret =
      targetOrder.type === 'S'
        ? db.retailers.find((r) => r.id === targetOrder.from_id)
        : undefined;

    const linkedInvoice = db.invoices.find((i) => i.order_id === targetOrder.id);
    const linkedDispatch = db.dispatches.find((d) => d.order_id === targetOrder.id);

    const itemsWithMeta = targetOrder.items.map((item) => {
      const product = db.products.find((p) => p.id === item.product_id);
      const availableStock =
        role === 'retailer'
          ? undefined
          : db.batches
              .filter((b) => b.product_id === item.product_id)
              .reduce((s, b) => s + b.qty, 0);
      return {
        itemId: item.id,
        product,
        qty: item.qty,
        freeQty: item.free_qty,
        rate: item.rate,
        discount: item.discount,
        tax: item.tax,
        availableStock,
      };
    });

    return {
      ok: true,
      code,
      status: 'Barcode Found',
      reason: `Order ${targetOrder.order_no} found (${targetOrder.status}).`,
      payload: {
        kind: 'order',
        order: targetOrder,
        partyName: targetOrder.type === 'P' ? dist?.name ?? targetOrder.from_id : ret?.name ?? targetOrder.from_id,
        partySubtext:
          targetOrder.type === 'P'
            ? `Primary PO · Distributor Code: ${dist?.code ?? targetOrder.from_id}`
            : `Shop Order · ${ret?.type ?? 'Retailer'} · ${ret?.address ?? ''}`,
        linkedInvoice,
        linkedDispatch,
        itemsWithMeta,
      },
    };
  }

  // Anything else matched that isn't permitted for the current role
  if (matchedInvoice || matchedCreditNote || matchedDispatch) {
    return {
      ok: false,
      code,
      status: 'Unauthorized Action',
      reason: 'This document barcode is outside your role permissions.',
      payload: null,
    };
  }

  // Nothing found in database
  const looksLikeOrder = code.startsWith('PO-') || code.startsWith('SO-') || code.startsWith('ORD-');
  return {
    ok: false,
    code,
    status: looksLikeOrder ? 'Order Not Found' : 'Barcode Not Registered',
    reason: looksLikeOrder
      ? `No order matching "${code}" exists in the database.`
      : `No registered product or record found for "${code}".`,
    payload: null,
  };
}
