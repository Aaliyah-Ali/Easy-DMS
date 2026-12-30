import { AuthUser, hasPerm, pushAuditLog, requireAuth, requirePerm, serializeCompany, serializeUser } from "./auth.ts";
import { addDaysISO, ApiError, dateStr, jsonResponse, moneyStr, parseJsonBody, parsePosInt, sql, todayISO, toNum, tsStr } from "./db.ts";

// Helper: resolve distributor strictly inside caller's company
async function resolveDist(user: AuthUser, explicitId: unknown): Promise<number> {
  const hasExplicit = explicitId !== undefined && explicitId !== null && String(explicitId).trim() !== "";
  const parsed = hasExplicit ? parsePosInt(explicitId, "distributor_id") : null;
  if (user.role_name === "Distributor") {
    if (!user.linked_distributor_id) throw new ApiError(400, "Your Distributor account is not linked to a Distributor record yet.");
    if (parsed !== null && parsed !== user.linked_distributor_id) throw new ApiError(403, "You can only act for your own linked distributor.");
    return user.linked_distributor_id;
  }
  if (parsed !== null) {
    const [d] = await sql`SELECT id FROM public.distributors WHERE id = ${parsed} AND company_id = ${user.company_id}`;
    if (!d) throw new ApiError(404, "Distributor not found.");
    return d.id;
  }
  if (user.linked_distributor_id) return user.linked_distributor_id;
  const [first] = await sql`SELECT id FROM public.distributors WHERE company_id = ${user.company_id} AND status = 'Active' ORDER BY id LIMIT 1`;
  if (!first) throw new ApiError(400, "No active distributor found in your company.");
  return first.id;
}

// deno-lint-ignore no-explicit-any
async function nextDocNo(tx: any, table: "orders" | "invoices" | "credit_notes", companyId: number, prefix: string, start = 1001) {
  let count = 0;
  if (table === "orders") {
    const [r] = await tx`SELECT COUNT(*)::int AS c FROM public.orders WHERE company_id = ${companyId}`;
    count = Number(r.c);
  } else if (table === "invoices") {
    const [r] = await tx`SELECT COUNT(*)::int AS c FROM public.invoices WHERE company_id = ${companyId}`;
    count = Number(r.c);
  } else {
    const [r] = await tx`SELECT COUNT(*)::int AS c FROM public.credit_notes WHERE company_id = ${companyId}`;
    count = Number(r.c);
  }
  let num = start + count;
  while (true) {
    const candidate = `${prefix}-${num}`;
    let dup;
    if (table === "orders") dup = await tx`SELECT id FROM public.orders WHERE company_id = ${companyId} AND order_no = ${candidate} LIMIT 1`;
    else if (table === "invoices") dup = await tx`SELECT id FROM public.invoices WHERE company_id = ${companyId} AND invoice_no = ${candidate} LIMIT 1`;
    else dup = await tx`SELECT id FROM public.credit_notes WHERE company_id = ${companyId} AND note_no = ${candidate} LIMIT 1`;
    if (dup.length === 0) return candidate;
    num += 1;
  }
}

function fmtOrder(o: Record<string, unknown>, items: Record<string, unknown>[]) {
  const isP = o.type === "P";
  return {
    id: o.id,
    order_no: o.order_no,
    type: o.type,
    from_id: isP ? o.distributor_id : o.retailer_id,
    to_id: isP ? o.company_id : o.distributor_id,
    created_by_user_id: o.created_by_user_id,
    date: dateStr(o.date),
    status: o.status,
    subtotal: moneyStr(toNum(o.subtotal)),
    discount_total: moneyStr(toNum(o.discount_total)),
    tax_total: moneyStr(toNum(o.tax_total)),
    total: moneyStr(toNum(o.total)),
    scheme_applied_name: o.scheme_applied_name || "",
    notes: o.notes || "",
    items: items.map((it) => ({
      id: it.id,
      order_id: it.order_id,
      product_id: it.product_id,
      qty: Number(it.qty),
      free_qty: Number(it.free_qty),
      rate: moneyStr(toNum(it.rate)),
      discount: moneyStr(toNum(it.discount)),
      tax: moneyStr(toNum(it.tax)),
    })),
  };
}

function fmtInv(i: Record<string, unknown>) {
  return {
    id: i.id,
    order_id: i.order_id,
    order_type: i.order_type,
    party_id: i.order_type === "P" ? i.distributor_id : i.retailer_id,
    party_name: i.party_name,
    invoice_no: i.invoice_no,
    date: dateStr(i.date),
    due_date: dateStr(i.due_date),
    subtotal: moneyStr(toNum(i.subtotal)),
    discount_total: moneyStr(toNum(i.discount_total)),
    tax_total: moneyStr(toNum(i.tax_total)),
    total: moneyStr(toNum(i.total)),
    paid_amount: moneyStr(toNum(i.paid_amount)),
    status: i.status,
  };
}

function fmtInvRow(r: Record<string, unknown>) {
  return {
    ...r,
    expiry_date: dateStr(r.expiry_date),
    created_date: tsStr(r.created_date),
    updated_date: tsStr(r.updated_date),
  };
}

function fmtTransfer(r: Record<string, unknown>) {
  return {
    ...r,
    requested_date: tsStr(r.requested_date),
    approved_date: tsStr(r.approved_date),
    completed_date: tsStr(r.completed_date),
  };
}

async function calcLine(companyId: number, product: Record<string, unknown>, qty: number, orderType: string) {
  const today = todayISO();
  const rate = toNum(orderType === "P" ? product.pts : product.ptr);
  const lineSub = rate * qty;
  let discount = 0;
  let freeQty = 0;
  let schemeName = "";

  const schemes = await sql`
    SELECT s.id, s.name, s.type, s.rule_json
    FROM public.schemes s
    JOIN public.scheme_products sp ON sp.scheme_id = s.id
    WHERE s.company_id = ${companyId} AND s.status = 'Active'
      AND s.start <= ${today} AND s.end >= ${today}
      AND sp.product_id = ${product.id}
    ORDER BY s.id
  `;
  for (const s of schemes) {
    const rule = (s.rule_json || {}) as Record<string, unknown>;
    const minQty = Number(rule.min_qty || 0);
    if (qty < minQty) continue;
    if (s.type === "PERCENT_DISCOUNT" && rule.discount_percent) {
      discount = Math.round(lineSub * (toNum(rule.discount_percent) / 100) * 100) / 100;
      schemeName = String(s.name);
      break;
    }
    if (s.type === "FREE_GOODS" && rule.buy_qty && rule.free_qty) {
      const buy = Number(rule.buy_qty);
      if (buy > 0) {
        freeQty = Math.floor(qty / buy) * Number(rule.free_qty);
        schemeName = String(s.name);
        break;
      }
    }
  }
  const taxable = lineSub - discount;
  const tax = Math.round(taxable * (toNum(product.tax_rate) / 100) * 100) / 100;
  return { rate, discount, freeQty, tax, lineTotal: taxable + tax, schemeName };
}

export async function handleDmsRoute(req: Request, path: string, url: URL): Promise<Response | null> {
  const method = req.method.toUpperCase();

  // ── BOOTSTRAP ─────────────────────────────────────────────────────────────
  if (path === "/dms/bootstrap" && method === "GET") {
    const user = await requireAuth(req);
    const cid = user.company_id;
    const rn = user.role_name;

    const canUsers = hasPerm(user, "users:manage");
    const canDistView = hasPerm(user, ["distributors:view", "distributors:approve"]);
    const canReports = hasPerm(user, "reports:view");
    const canProducts = hasPerm(user, ["products:view", "products:manage", "orders:primary_create", "orders:secondary_create", "orders:primary_approve", "orders:secondary_manage", "stock:view", "schemes:view", "reports:view"]);
    const canRetailers = hasPerm(user, ["retailers:view", "retailers:manage", "orders:secondary_create", "orders:secondary_manage"]);
    const canStock = hasPerm(user, ["stock:view", "stock:manage"]);
    const canStockSummary = canStock || (canReports && (rn === "Super Admin" || rn === "Company Manager"));
    const canSchemes = hasPerm(user, ["schemes:view", "schemes:manage", "orders:primary_create", "orders:secondary_create"]);
    const canInvoices = hasPerm(user, ["invoices:view", "payments:record", "reports:view"]);
    const canClaims = hasPerm(user, ["claims:create", "claims:approve"]);
    const canCreditNotes = hasPerm(user, ["credit_notes:view", "claims:approve"]);
    const canDispatches = hasPerm(user, ["dispatches:view", "dispatches:update"]);

    // Users
    let usersRows: AuthUser[] = [];
    if (canUsers) {
      usersRows = await sql<AuthUser[]>`
        SELECT u.id, u.company_id, u.name, u.email, u.phone, u.address, u.business_name, u.status, u.password_hash, u.role_id,
               u.linked_distributor_id, u.linked_retailer_id, r.name AS role_name, r.permissions AS role_permissions,
               c.name AS company_name, c.code AS company_code, c.gst_no AS company_gst_no, c.address AS company_address,
               c.phone AS company_phone, c.invoice_prefix AS company_invoice_prefix, c.order_prefix AS company_order_prefix,
               c.default_credit_days AS company_default_credit_days, c.status AS company_status
        FROM public.users u JOIN public.roles r ON r.id = u.role_id JOIN public.companies c ON c.id = u.company_id
        WHERE u.company_id = ${cid} ORDER BY u.id`;
    } else if (rn === "Distributor" && user.linked_distributor_id) {
      usersRows = await sql<AuthUser[]>`
        SELECT u.id, u.company_id, u.name, u.email, u.phone, u.address, u.business_name, u.status, u.password_hash, u.role_id,
               u.linked_distributor_id, u.linked_retailer_id, r.name AS role_name, r.permissions AS role_permissions,
               c.name AS company_name, c.code AS company_code, c.gst_no AS company_gst_no, c.address AS company_address,
               c.phone AS company_phone, c.invoice_prefix AS company_invoice_prefix, c.order_prefix AS company_order_prefix,
               c.default_credit_days AS company_default_credit_days, c.status AS company_status
        FROM public.users u JOIN public.roles r ON r.id = u.role_id JOIN public.companies c ON c.id = u.company_id
        WHERE u.company_id = ${cid} AND (u.id = ${user.id} OR (r.name = 'Salesman' AND u.linked_distributor_id = ${user.linked_distributor_id}))
        ORDER BY u.id`;
    } else {
      usersRows = [user];
    }

    const roles = (canUsers || hasPerm(user, "roles:view"))
      ? await sql`SELECT id, name, permissions FROM public.roles ORDER BY id`
      : [{ id: user.role_id, name: user.role_name, permissions: user.role_permissions }];

    let territories: Record<string, unknown>[] = [];
    let distributors: Record<string, unknown>[] = [];
    if (canDistView || canReports) {
      territories = await sql`SELECT id, company_id, name, region, city FROM public.territories WHERE company_id = ${cid} ORDER BY id`;
      distributors = await sql`
        SELECT d.*, t.name AS territory_name, t.region, t.city
        FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id
        WHERE d.company_id = ${cid} ORDER BY d.id`;
    } else if ((rn === "Distributor" || rn === "Salesman") && user.linked_distributor_id) {
      distributors = await sql`
        SELECT d.*, t.name AS territory_name, t.region, t.city
        FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id
        WHERE d.company_id = ${cid} AND d.id = ${user.linked_distributor_id}`;
      territories = await sql`
        SELECT DISTINCT t.id, t.company_id, t.name, t.region, t.city
        FROM public.territories t JOIN public.distributors d ON d.territory_id = t.id
        WHERE t.company_id = ${cid} AND d.id = ${user.linked_distributor_id}`;
    }

    let beats: Record<string, unknown>[] = [];
    let retailers: Record<string, unknown>[] = [];
    if (canRetailers) {
      if (rn === "Distributor") {
        if (user.linked_distributor_id) {
          retailers = await sql`SELECT r.* FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE d.company_id = ${cid} AND r.distributor_id = ${user.linked_distributor_id} ORDER BY r.id`;
          beats = await sql`SELECT DISTINCT b.* FROM public.beats b LEFT JOIN public.retailers r ON r.beat_id = b.id LEFT JOIN public.users u ON u.id = b.salesman_id WHERE b.company_id = ${cid} AND (u.linked_distributor_id = ${user.linked_distributor_id} OR r.distributor_id = ${user.linked_distributor_id}) ORDER BY b.id`;
        }
      } else if (rn === "Salesman") {
        if (user.linked_distributor_id) {
          retailers = await sql`SELECT r.* FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE d.company_id = ${cid} AND r.distributor_id = ${user.linked_distributor_id} ORDER BY r.id`;
          beats = await sql`SELECT DISTINCT b.* FROM public.beats b LEFT JOIN public.users u ON u.id = b.salesman_id WHERE b.company_id = ${cid} AND (b.salesman_id = ${user.id} OR u.linked_distributor_id = ${user.linked_distributor_id}) ORDER BY b.id`;
        } else {
          beats = await sql`SELECT * FROM public.beats WHERE company_id = ${cid} AND salesman_id = ${user.id} ORDER BY id`;
        }
      } else if (rn === "Retailer") {
        if (user.linked_retailer_id) {
          retailers = await sql`SELECT r.* FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE d.company_id = ${cid} AND r.id = ${user.linked_retailer_id}`;
          beats = await sql`SELECT DISTINCT b.* FROM public.beats b JOIN public.retailers r ON r.beat_id = b.id WHERE b.company_id = ${cid} AND r.id = ${user.linked_retailer_id}`;
        }
      } else {
        retailers = await sql`SELECT r.* FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE d.company_id = ${cid} ORDER BY r.id`;
        beats = await sql`SELECT * FROM public.beats WHERE company_id = ${cid} ORDER BY id`;
      }
    }

    const categories = canProducts ? await sql`SELECT * FROM public.categories WHERE company_id = ${cid} ORDER BY id` : [];
    const products = canProducts ? await sql`SELECT * FROM public.products WHERE company_id = ${cid} ORDER BY id` : [];

    let warehouses: Record<string, unknown>[] = [];
    let batches: Record<string, unknown>[] = [];
    if (canStockSummary) {
      if (rn === "Distributor") {
        if (user.linked_distributor_id) {
          warehouses = await sql`SELECT w.* FROM public.warehouses w JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${cid} AND w.distributor_id = ${user.linked_distributor_id} ORDER BY w.id`;
          batches = await sql`SELECT b.* FROM public.batches b JOIN public.warehouses w ON w.id = b.warehouse_id JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${cid} AND w.distributor_id = ${user.linked_distributor_id} ORDER BY b.expiry, b.id`;
        }
      } else {
        warehouses = await sql`SELECT w.* FROM public.warehouses w JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${cid} ORDER BY w.id`;
        batches = await sql`SELECT b.* FROM public.batches b JOIN public.warehouses w ON w.id = b.warehouse_id JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${cid} ORDER BY b.expiry, b.id`;
      }
    }

    let schemes: Record<string, unknown>[] = [];
    if (canSchemes) {
      const sRows = await sql`SELECT * FROM public.schemes WHERE company_id = ${cid} ORDER BY id DESC`;
      const spRows = sRows.length > 0 ? await sql`SELECT scheme_id, product_id FROM public.scheme_products WHERE scheme_id = ANY(${sRows.map((x) => x.id)})` : [];
      schemes = sRows.map((s) => ({
        ...s,
        start: dateStr(s.start),
        end: dateStr(s.end),
        product_ids: spRows.filter((sp) => sp.scheme_id === s.id).map((sp) => sp.product_id),
      }));
    }

    // Orders scoped by role
    let orderRows: Record<string, unknown>[] = [];
    if (rn === "Company Manager") orderRows = await sql`SELECT * FROM public.orders WHERE company_id = ${cid} AND type = 'P' ORDER BY id DESC`;
    else if (rn === "Distributor" && user.linked_distributor_id) orderRows = await sql`SELECT * FROM public.orders WHERE company_id = ${cid} AND distributor_id = ${user.linked_distributor_id} ORDER BY id DESC`;
    else if (rn === "Retailer" && user.linked_retailer_id) orderRows = await sql`SELECT * FROM public.orders WHERE company_id = ${cid} AND retailer_id = ${user.linked_retailer_id} AND type = 'S' ORDER BY id DESC`;
    else if (rn === "Salesman" && user.linked_distributor_id) orderRows = await sql`SELECT * FROM public.orders WHERE company_id = ${cid} AND distributor_id = ${user.linked_distributor_id} AND type = 'S' ORDER BY id DESC`;
    else if (hasPerm(user, ["orders:primary_approve", "orders:secondary_manage"])) orderRows = await sql`SELECT * FROM public.orders WHERE company_id = ${cid} ORDER BY id DESC`;

    const orderItems = orderRows.length > 0
      ? await sql`SELECT * FROM public.order_items WHERE order_id = ANY(${orderRows.map((x) => x.id)}) ORDER BY id`
      : [];
    const orders = orderRows.map((o) => fmtOrder(o, orderItems.filter((it) => it.order_id === o.id)));

    // Invoices & Payments
    let invRows: Record<string, unknown>[] = [];
    if (canInvoices) {
      if (rn === "Distributor" && user.linked_distributor_id) invRows = await sql`SELECT * FROM public.invoices WHERE company_id = ${cid} AND distributor_id = ${user.linked_distributor_id} ORDER BY id DESC`;
      else if (rn === "Retailer" && user.linked_retailer_id) invRows = await sql`SELECT * FROM public.invoices WHERE company_id = ${cid} AND retailer_id = ${user.linked_retailer_id} AND order_type = 'S' ORDER BY id DESC`;
      else if (rn === "Salesman" && user.linked_distributor_id) invRows = await sql`SELECT * FROM public.invoices WHERE company_id = ${cid} AND distributor_id = ${user.linked_distributor_id} AND order_type = 'S' ORDER BY id DESC`;
      else invRows = await sql`SELECT * FROM public.invoices WHERE company_id = ${cid} ORDER BY id DESC`;
    }
    const invoices = invRows.map(fmtInv);
    const payments = invRows.length > 0
      ? (await sql`SELECT * FROM public.payments WHERE invoice_id = ANY(${invRows.map((x) => x.id)}) ORDER BY id DESC`).map((p) => ({ ...p, date: dateStr(p.date), amount: moneyStr(toNum(p.amount)) }))
      : [];

    // Claims & Credit Notes
    let claims: Record<string, unknown>[] = [];
    if (canClaims) {
      claims = rn === "Distributor"
        ? (user.linked_distributor_id ? await sql`SELECT cl.* FROM public.claims cl JOIN public.distributors d ON d.id = cl.distributor_id WHERE d.company_id = ${cid} AND cl.distributor_id = ${user.linked_distributor_id} ORDER BY cl.id DESC` : [])
        : await sql`SELECT cl.* FROM public.claims cl JOIN public.distributors d ON d.id = cl.distributor_id WHERE d.company_id = ${cid} ORDER BY cl.id DESC`;
      claims = claims.map((c) => ({ ...c, date: dateStr(c.date), amount: moneyStr(toNum(c.amount)) }));
    }
    let creditNotes: Record<string, unknown>[] = [];
    if (canCreditNotes) {
      creditNotes = rn === "Distributor"
        ? (user.linked_distributor_id ? await sql`SELECT * FROM public.credit_notes WHERE company_id = ${cid} AND distributor_id = ${user.linked_distributor_id} ORDER BY id DESC` : [])
        : await sql`SELECT * FROM public.credit_notes WHERE company_id = ${cid} ORDER BY id DESC`;
      creditNotes = creditNotes.map((cn) => ({ ...cn, date: dateStr(cn.date), amount: moneyStr(toNum(cn.amount)) }));
    }

    // Dispatches
    let dispatches: Record<string, unknown>[] = [];
    if (canDispatches) {
      let dpRows: Record<string, unknown>[] = [];
      if (rn === "Distributor") {
        if (user.linked_distributor_id) dpRows = await sql`SELECT dp.*, o.order_no, inv.invoice_no, inv.total AS invoice_total FROM public.dispatches dp JOIN public.orders o ON o.id = dp.order_id JOIN public.invoices inv ON inv.id = dp.invoice_id WHERE o.company_id = ${cid} AND o.distributor_id = ${user.linked_distributor_id} ORDER BY dp.id DESC`;
      } else if (rn === "Delivery Staff") {
        dpRows = await sql`SELECT dp.*, o.order_no, inv.invoice_no, inv.total AS invoice_total FROM public.dispatches dp JOIN public.orders o ON o.id = dp.order_id JOIN public.invoices inv ON inv.id = dp.invoice_id WHERE o.company_id = ${cid} AND (dp.driver_id = ${user.id} OR dp.driver_id IS NULL) ORDER BY dp.id DESC`;
      } else {
        dpRows = await sql`SELECT dp.*, o.order_no, inv.invoice_no, inv.total AS invoice_total FROM public.dispatches dp JOIN public.orders o ON o.id = dp.order_id JOIN public.invoices inv ON inv.id = dp.invoice_id WHERE o.company_id = ${cid} ORDER BY dp.id DESC`;
      }
      const dpItems = dpRows.length > 0
        ? await sql`SELECT oi.id AS item_id, oi.order_id, oi.product_id, p.name AS product_name, p.sku AS product_sku, oi.qty, oi.free_qty FROM public.order_items oi JOIN public.products p ON p.id = oi.product_id WHERE oi.order_id = ANY(${dpRows.map((x) => x.order_id)})`
        : [];
      dispatches = dpRows.map((dp) => ({
        ...dp,
        delivered_at: dp.delivered_at ? dateStr(dp.delivered_at) : null,
        invoice_total: moneyStr(toNum(dp.invoice_total)),
        items_summary: dpItems.filter((it) => it.order_id === dp.order_id),
      }));
    }

    const auditLogs = (canReports || hasPerm(user, "settings:manage"))
      ? (await sql`SELECT * FROM public.audit_logs WHERE company_id = ${cid} ORDER BY id DESC LIMIT 100`).map((al) => ({ ...al, date: dateStr(al.date), created_at: tsStr(al.created_at) }))
      : [];

    // Transfer datasets
    let invLots: Record<string, unknown>[] = [];
    let demands: Record<string, unknown>[] = [];
    let transfers: Record<string, unknown>[] = [];
    let transferLogs: Record<string, unknown>[] = [];
    if (canStock) {
      if (rn === "Distributor") {
        if (user.linked_distributor_id) {
          const did = user.linked_distributor_id;
          invLots = await sql`SELECT di.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku, t.region, t.city FROM public.distributor_inventory di JOIN public.distributors d ON d.id = di.distributor_id JOIN public.territories t ON t.id = d.territory_id JOIN public.products p ON p.id = di.product_id WHERE d.company_id = ${cid} AND di.distributor_id = ${did} ORDER BY di.expiry_date, di.id`;
          demands = await sql`SELECT dd.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku FROM public.distributor_demands dd JOIN public.distributors d ON d.id = dd.distributor_id JOIN public.products p ON p.id = dd.product_id WHERE d.company_id = ${cid} AND dd.distributor_id = ${did} ORDER BY dd.id DESC`;
          transfers = await sql`SELECT tr.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name, p.sku AS product_sku FROM public.distributor_transfers tr JOIN public.distributors fd ON fd.id = tr.from_distributor_id JOIN public.distributors td ON td.id = tr.to_distributor_id JOIN public.products p ON p.id = tr.product_id WHERE fd.company_id = ${cid} AND (tr.from_distributor_id = ${did} OR tr.to_distributor_id = ${did}) ORDER BY tr.id DESC`;
          transferLogs = await sql`SELECT tl.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name, u.name AS action_by_name FROM public.distributor_transfer_logs tl JOIN public.distributors fd ON fd.id = tl.from_distributor_id JOIN public.distributors td ON td.id = tl.to_distributor_id JOIN public.products p ON p.id = tl.product_id JOIN public.users u ON u.id = tl.action_by_user_id WHERE fd.company_id = ${cid} AND (tl.from_distributor_id = ${did} OR tl.to_distributor_id = ${did}) ORDER BY tl.id DESC`;
        }
      } else {
        invLots = await sql`SELECT di.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku, t.region, t.city FROM public.distributor_inventory di JOIN public.distributors d ON d.id = di.distributor_id JOIN public.territories t ON t.id = d.territory_id JOIN public.products p ON p.id = di.product_id WHERE d.company_id = ${cid} ORDER BY di.expiry_date, di.id`;
        demands = await sql`SELECT dd.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku FROM public.distributor_demands dd JOIN public.distributors d ON d.id = dd.distributor_id JOIN public.products p ON p.id = dd.product_id WHERE d.company_id = ${cid} ORDER BY dd.id DESC`;
        transfers = await sql`SELECT tr.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name, p.sku AS product_sku FROM public.distributor_transfers tr JOIN public.distributors fd ON fd.id = tr.from_distributor_id JOIN public.distributors td ON td.id = tr.to_distributor_id JOIN public.products p ON p.id = tr.product_id WHERE fd.company_id = ${cid} ORDER BY tr.id DESC`;
        transferLogs = await sql`SELECT tl.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name, u.name AS action_by_name FROM public.distributor_transfer_logs tl JOIN public.distributors fd ON fd.id = tl.from_distributor_id JOIN public.distributors td ON td.id = tl.to_distributor_id JOIN public.products p ON p.id = tl.product_id JOIN public.users u ON u.id = tl.action_by_user_id WHERE fd.company_id = ${cid} ORDER BY tl.id DESC`;
      }
    }

    return jsonResponse({
      company: serializeCompany(user),
      roles,
      users: usersRows.map(serializeUser),
      territories,
      distributors: distributors.map((d) => ({ ...d, credit_limit: moneyStr(toNum(d.credit_limit)) })),
      beats,
      retailers: retailers.map((r) => ({ ...r, credit_limit: moneyStr(toNum(r.credit_limit)) })),
      categories,
      products: products.map((p) => ({ ...p, mrp: moneyStr(toNum(p.mrp)), pts: moneyStr(toNum(p.pts)), ptr: moneyStr(toNum(p.ptr)), tax_rate: moneyStr(toNum(p.tax_rate)) })),
      warehouses,
      batches: batches.map((b) => ({ ...b, expiry: dateStr(b.expiry) })),
      schemes,
      orders,
      invoices,
      payments,
      claims,
      credit_notes: creditNotes,
      dispatches,
      audit_logs: auditLogs,
      distributor_inventory: invLots.map(fmtInvRow),
      distributor_demands: demands.map((d) => ({ ...d, requested_date: dateStr(d.requested_date), required_by_date: d.required_by_date ? dateStr(d.required_by_date) : null })),
      distributor_transfers: transfers.map(fmtTransfer),
      distributor_transfer_logs: transferLogs.map((l) => ({ ...l, action_date: tsStr(l.action_date) })),
    });
  }

  // ── TERRITORIES ───────────────────────────────────────────────────────────
  if (path === "/dms/territories" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["distributors:view", "distributors:approve", "settings:manage", "stock:view", "reports:view"]);
      return jsonResponse(await sql`SELECT * FROM public.territories WHERE company_id = ${user.company_id} ORDER BY id`);
    }
    requirePerm(user, ["settings:manage", "distributors:approve"]);
    const body = await parseJsonBody(req);
    const name = String(body.name || "").trim();
    const region = String(body.region || "").trim();
    const city = String(body.city || "").trim();
    if (!name || !region || !city) throw new ApiError(400, "Name, region, and explicit city are required.");
    const dup = await sql`SELECT id FROM public.territories WHERE company_id = ${user.company_id} AND name = ${name}`;
    if (dup.length > 0) throw new ApiError(400, { name: "Territory already exists." });
    const [row] = await sql`INSERT INTO public.territories (company_id, name, region, city) VALUES (${user.company_id}, ${name}, ${region}, ${city}) RETURNING *`;
    return jsonResponse(row, 201);
  }

  // ── DISTRIBUTORS ──────────────────────────────────────────────────────────
  if (path === "/dms/distributors" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["distributors:view", "distributors:approve", "orders:primary_create", "stock:view", "retailers:manage", "reports:view", "users:manage"]);
      const rows = (user.role_name === "Distributor" || user.role_name === "Salesman") && user.linked_distributor_id
        ? await sql`SELECT d.*, t.name AS territory_name, t.region, t.city FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id WHERE d.company_id = ${user.company_id} AND d.id = ${user.linked_distributor_id}`
        : await sql`SELECT d.*, t.name AS territory_name, t.region, t.city FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id WHERE d.company_id = ${user.company_id} ORDER BY d.id`;
      return jsonResponse(rows.map((d) => ({ ...d, credit_limit: moneyStr(toNum(d.credit_limit)) })));
    }
    requirePerm(user, ["distributors:approve", "settings:manage"]);
    const body = await parseJsonBody(req);
    const terId = parsePosInt(body.territory_id ?? body.territory, "territory_id");
    const [ter] = await sql`SELECT id FROM public.territories WHERE id = ${terId} AND company_id = ${user.company_id}`;
    if (!ter) throw new ApiError(400, { territory_id: "Territory does not belong to your company." });
    const code = String(body.code || "").trim().toUpperCase();
    const name = String(body.name || "").trim();
    if (!code || !name) throw new ApiError(400, "Distributor code and name are required.");
    const dup = await sql`SELECT id FROM public.distributors WHERE company_id = ${user.company_id} AND code = ${code}`;
    if (dup.length > 0) throw new ApiError(400, { code: "Distributor code already exists." });
    const [row] = await sql.begin(async (tx) => {
      const [d] = await tx`
        INSERT INTO public.distributors (company_id, territory_id, code, name, gst_no, address, contact_person, phone, credit_limit, status)
        VALUES (${user.company_id}, ${terId}, ${code}, ${name}, ${String(body.gst_no || "").trim().toUpperCase()}, ${String(body.address || "").trim()}, ${String(body.contact_person || "").trim()}, ${String(body.phone || "").trim()}, ${moneyStr(toNum(body.credit_limit, 0))}, 'Pending')
        RETURNING *`;
      await pushAuditLog(tx, user.company_id, user, "Distributor Created", `${code} - ${name}`);
      return [d];
    });
    return jsonResponse({ ...row, credit_limit: moneyStr(toNum(row.credit_limit)) }, 201);
  }

  const distStatusMatch = path.match(/^\/dms\/distributors\/(\d+)\/status$/);
  if (distStatusMatch && method === "PATCH") {
    const user = await requireAuth(req);
    requirePerm(user, "distributors:approve");
    const did = Number(distStatusMatch[1]);
    const body = await parseJsonBody(req);
    const nextStatus = String(body.status || "");
    if (!["Pending", "Active", "Suspended", "Blocked"].includes(nextStatus)) throw new ApiError(400, "Invalid distributor status.");
    const [updated] = await sql.begin(async (tx) => {
      const [d] = await tx`SELECT * FROM public.distributors WHERE id = ${did} AND company_id = ${user.company_id} FOR UPDATE`;
      if (!d) throw new ApiError(404, "Distributor not found.");
      const [u] = await tx`UPDATE public.distributors SET status = ${nextStatus} WHERE id = ${did} RETURNING *`;
      if (nextStatus === "Active") {
        const whs = await tx`SELECT id FROM public.warehouses WHERE distributor_id = ${did} LIMIT 1`;
        if (whs.length === 0) {
          await tx`INSERT INTO public.warehouses (distributor_id, name, location) VALUES (${did}, ${`${d.name} Main Godown`}, ${d.address || "Main"})`;
        }
      }
      await pushAuditLog(tx, user.company_id, user, "Distributor Status", `${d.name} -> ${nextStatus}`);
      return [u];
    });
    return jsonResponse({ ...updated, credit_limit: moneyStr(toNum(updated.credit_limit)) });
  }

  // ── BEATS & RETAILERS ─────────────────────────────────────────────────────
  if (path === "/dms/beats" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["retailers:view", "retailers:manage", "orders:secondary_create", "users:manage"]);
      return jsonResponse(await sql`SELECT * FROM public.beats WHERE company_id = ${user.company_id} ORDER BY id`);
    }
    requirePerm(user, ["retailers:manage", "settings:manage", "users:manage"]);
    const body = await parseJsonBody(req);
    const salesmanId = parsePosInt(body.salesman_id ?? body.salesman, "salesman_id");
    const [sm] = await sql`SELECT u.id FROM public.users u JOIN public.roles r ON r.id = u.role_id WHERE u.id = ${salesmanId} AND u.company_id = ${user.company_id} AND r.name = 'Salesman'`;
    if (!sm) throw new ApiError(400, { salesman_id: "Select a valid Salesman user in your company." });
    const name = String(body.name || "").trim();
    const route = String(body.route || "").trim();
    if (!name || !route) throw new ApiError(400, "Beat name and route are required.");
    const [row] = await sql`INSERT INTO public.beats (company_id, salesman_id, name, route) VALUES (${user.company_id}, ${salesmanId}, ${name}, ${route}) RETURNING *`;
    return jsonResponse(row, 201);
  }

  if (path === "/dms/retailers" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["retailers:view", "retailers:manage", "orders:secondary_create", "orders:secondary_manage", "users:manage"]);
      return jsonResponse(await sql`SELECT r.* FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE d.company_id = ${user.company_id} ORDER BY r.id`);
    }
    requirePerm(user, "retailers:manage");
    const body = await parseJsonBody(req);
    const distId = await resolveDist(user, body.distributor_id ?? body.distributor);
    const beatId = parsePosInt(body.beat_id ?? body.beat, "beat_id");
    const [beat] = await sql`SELECT id FROM public.beats WHERE id = ${beatId} AND company_id = ${user.company_id}`;
    if (!beat) throw new ApiError(400, { beat_id: "Beat does not belong to your company." });
    const name = String(body.name || "").trim();
    if (!name) throw new ApiError(400, { name: "Retailer name is required." });
    const [row] = await sql`
      INSERT INTO public.retailers (distributor_id, beat_id, name, gst_no, type, address, phone, credit_limit, status)
      VALUES (${distId}, ${beatId}, ${name}, ${String(body.gst_no || "Unregistered").trim()}, ${String(body.type || "Chemist").trim()}, ${String(body.address || "").trim()}, ${String(body.phone || "").trim()}, ${moneyStr(toNum(body.credit_limit, 0))}, 'Active')
      RETURNING *`;
    return jsonResponse({ ...row, credit_limit: moneyStr(toNum(row.credit_limit)) }, 201);
  }

  // ── CATEGORIES & PRODUCTS ─────────────────────────────────────────────────
  if (path === "/dms/categories" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") return jsonResponse(await sql`SELECT * FROM public.categories WHERE company_id = ${user.company_id} ORDER BY id`);
    requirePerm(user, ["products:manage", "settings:manage"]);
    const body = await parseJsonBody(req);
    const name = String(body.name || "").trim();
    if (!name) throw new ApiError(400, { name: "Category name is required." });
    const dup = await sql`SELECT id FROM public.categories WHERE company_id = ${user.company_id} AND name = ${name}`;
    if (dup.length > 0) throw new ApiError(400, { name: "Category already exists." });
    const [row] = await sql`INSERT INTO public.categories (company_id, name, brand_id) VALUES (${user.company_id}, ${name}, ${String(body.brand_id || "BR-1")}) RETURNING *`;
    return jsonResponse(row, 201);
  }

  if (path === "/dms/products" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      const rows = await sql`SELECT * FROM public.products WHERE company_id = ${user.company_id} ORDER BY id`;
      return jsonResponse(rows.map((p) => ({ ...p, mrp: moneyStr(toNum(p.mrp)), pts: moneyStr(toNum(p.pts)), ptr: moneyStr(toNum(p.ptr)), tax_rate: moneyStr(toNum(p.tax_rate)) })));
    }
    requirePerm(user, "products:manage");
    const body = await parseJsonBody(req);
    const catId = parsePosInt(body.category_id ?? body.category, "category_id");
    const [cat] = await sql`SELECT id FROM public.categories WHERE id = ${catId} AND company_id = ${user.company_id}`;
    if (!cat) throw new ApiError(400, { category_id: "Category does not belong to your company." });
    const sku = String(body.sku || "").trim().toUpperCase();
    const name = String(body.name || "").trim();
    if (!sku || !name) throw new ApiError(400, "SKU and product name are required.");
    const dup = await sql`SELECT id FROM public.products WHERE company_id = ${user.company_id} AND sku = ${sku}`;
    if (dup.length > 0) throw new ApiError(400, { sku: "SKU already exists in your company." });
    const [p] = await sql`
      INSERT INTO public.products (company_id, category_id, sku, name, hsn, unit, pack_size, mrp, pts, ptr, tax_rate, reorder_level, status)
      VALUES (${user.company_id}, ${catId}, ${sku}, ${name}, ${String(body.hsn || "").trim()}, ${String(body.unit || "Box").trim()}, ${String(body.pack_size || "").trim()}, ${moneyStr(toNum(body.mrp))}, ${moneyStr(toNum(body.pts))}, ${moneyStr(toNum(body.ptr))}, ${moneyStr(toNum(body.tax_rate, 12))}, ${Math.max(0, Math.floor(toNum(body.reorder_level, 10)))}, 'Active')
      RETURNING *`;
    return jsonResponse({ ...p, mrp: moneyStr(toNum(p.mrp)), pts: moneyStr(toNum(p.pts)), ptr: moneyStr(toNum(p.ptr)), tax_rate: moneyStr(toNum(p.tax_rate)) }, 201);
  }

  const prodMatch = path.match(/^\/dms\/products\/(\d+)$/);
  if (prodMatch && method === "PATCH") {
    const user = await requireAuth(req);
    requirePerm(user, "products:manage");
    const pid = Number(prodMatch[1]);
    const body = await parseJsonBody(req);
    const [p] = await sql`SELECT * FROM public.products WHERE id = ${pid} AND company_id = ${user.company_id}`;
    if (!p) throw new ApiError(404, "Product not found.");
    const nextStatus = body.status !== undefined ? String(body.status) : p.status;
    const [u] = await sql`
      UPDATE public.products
      SET status = ${nextStatus}, mrp = ${moneyStr(toNum(body.mrp, toNum(p.mrp)))},
          pts = ${moneyStr(toNum(body.pts, toNum(p.pts)))}, ptr = ${moneyStr(toNum(body.ptr, toNum(p.ptr)))}
      WHERE id = ${pid} RETURNING *`;
    return jsonResponse({ ...u, mrp: moneyStr(toNum(u.mrp)), pts: moneyStr(toNum(u.pts)), ptr: moneyStr(toNum(u.ptr)), tax_rate: moneyStr(toNum(u.tax_rate)) });
  }

  // ── WAREHOUSES & BATCHES ──────────────────────────────────────────────────
  if (path === "/dms/warehouses" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["stock:view", "stock:manage"]);
      return jsonResponse(await sql`SELECT w.* FROM public.warehouses w JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${user.company_id} ORDER BY w.id`);
    }
    requirePerm(user, "stock:manage");
    const body = await parseJsonBody(req);
    const did = await resolveDist(user, body.distributor_id ?? body.distributor);
    const [w] = await sql`INSERT INTO public.warehouses (distributor_id, name, location) VALUES (${did}, ${String(body.name || "").trim()}, ${String(body.location || "").trim()}) RETURNING *`;
    return jsonResponse(w, 201);
  }

  if (path === "/dms/batches" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["stock:view", "stock:manage", "reports:view"]);
      const rows = user.role_name === "Distributor" && user.linked_distributor_id
        ? await sql`SELECT b.* FROM public.batches b JOIN public.warehouses w ON w.id = b.warehouse_id JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${user.company_id} AND w.distributor_id = ${user.linked_distributor_id} ORDER BY b.expiry, b.id`
        : await sql`SELECT b.* FROM public.batches b JOIN public.warehouses w ON w.id = b.warehouse_id JOIN public.distributors d ON d.id = w.distributor_id WHERE d.company_id = ${user.company_id} ORDER BY b.expiry, b.id`;
      return jsonResponse(rows.map((b) => ({ ...b, expiry: dateStr(b.expiry) })));
    }
    requirePerm(user, "stock:manage");
    const body = await parseJsonBody(req);
    const prodId = parsePosInt(body.product_id ?? body.product, "product_id");
    const qty = parsePosInt(body.qty, "qty");
    const batchNo = String(body.batch_no || "").trim().toUpperCase();
    const expiry = String(body.expiry || "").trim();
    if (!batchNo || !expiry) throw new ApiError(400, "Batch number and expiry date are required.");
    const [prod] = await sql`SELECT id FROM public.products WHERE id = ${prodId} AND company_id = ${user.company_id}`;
    if (!prod) throw new ApiError(404, "Product not found.");

    const [saved] = await sql.begin(async (tx) => {
      let whId = body.warehouse_id ? parsePosInt(body.warehouse_id, "warehouse_id") : null;
      let distId: number;
      if (whId) {
        const [w] = await tx`SELECT w.id, w.distributor_id FROM public.warehouses w JOIN public.distributors d ON d.id = w.distributor_id WHERE w.id = ${whId} AND d.company_id = ${user.company_id}`;
        if (!w) throw new ApiError(404, "Warehouse not found.");
        distId = w.distributor_id;
      } else {
        distId = await resolveDist(user, body.distributor_id);
        let [w] = await tx`SELECT id FROM public.warehouses WHERE distributor_id = ${distId} ORDER BY id LIMIT 1`;
        if (!w) {
          [w] = await tx`INSERT INTO public.warehouses (distributor_id, name, location) VALUES (${distId}, 'Main Godown', 'Default') RETURNING id`;
        }
        whId = w.id;
      }

      const [existing] = await tx`SELECT * FROM public.batches WHERE warehouse_id = ${whId} AND product_id = ${prodId} AND batch_no = ${batchNo} FOR UPDATE`;
      let batchRow;
      if (existing) {
        [batchRow] = await tx`UPDATE public.batches SET qty = qty + ${qty}, expiry = ${expiry} WHERE id = ${existing.id} RETURNING *`;
      } else {
        [batchRow] = await tx`INSERT INTO public.batches (warehouse_id, product_id, batch_no, expiry, qty) VALUES (${whId}, ${prodId}, ${batchNo}, ${expiry}, ${qty}) RETURNING *`;
      }

      // Mirror into DistributorInventory for peer transfers
      const distBatchNo = `D${distId}-${batchNo}`;
      const [inv] = await tx`SELECT * FROM public.distributor_inventory WHERE distributor_id = ${distId} AND product_id = ${prodId} AND distributor_batch_no = ${distBatchNo} FOR UPDATE`;
      if (inv) {
        const nextAvail = Number(inv.available_quantity) + qty;
        await tx`UPDATE public.distributor_inventory SET quantity_received = quantity_received + ${qty}, available_quantity = ${nextAvail}, stock_status = ${nextAvail > 0 ? "AVAILABLE" : "OUT_OF_STOCK"}, updated_date = NOW() WHERE id = ${inv.id}`;
      } else {
        await tx`INSERT INTO public.distributor_inventory (distributor_id, product_id, source_warehouse_id, original_batch_no, warehouse_batch_no, source_distributor_batch_no, distributor_batch_no, quantity_received, quantity_sold, quantity_transferred_in, quantity_transferred_out, quantity_damaged, quantity_returned, reserved_quantity, available_quantity, expiry_date, stock_status, created_date, updated_date) VALUES (${distId}, ${prodId}, ${whId}, ${batchNo}, ${batchNo}, '', ${distBatchNo}, ${qty}, 0, 0, 0, 0, 0, 0, ${qty}, ${expiry}, 'AVAILABLE', NOW(), NOW())`;
      }
      await pushAuditLog(tx, user.company_id, user, "Stock Batch Added", `${batchNo} (+${qty})`);
      return [batchRow];
    });
    return jsonResponse({ ...saved, expiry: dateStr(saved.expiry) }, 201);
  }

  const batchAdjMatch = path.match(/^\/dms\/batches\/(\d+)\/adjust$/);
  if (batchAdjMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, "stock:manage");
    const bid = Number(batchAdjMatch[1]);
    const body = await parseJsonBody(req);
    const delta = Math.trunc(toNum(body.delta, 0));
    const reason = String(body.reason || "Adjustment").trim();
    const [updated] = await sql.begin(async (tx) => {
      const [b] = await tx`SELECT b.*, w.distributor_id FROM public.batches b JOIN public.warehouses w ON w.id = b.warehouse_id JOIN public.distributors d ON d.id = w.distributor_id WHERE b.id = ${bid} AND d.company_id = ${user.company_id} FOR UPDATE`;
      if (!b) throw new ApiError(404, "Batch not found.");
      const nextQty = Number(b.qty) + delta;
      if (nextQty < 0) throw new ApiError(400, "Stock cannot become negative.");
      const [u] = await tx`UPDATE public.batches SET qty = ${nextQty} WHERE id = ${bid} RETURNING *`;
      const distBatchNo = `D${b.distributor_id}-${b.batch_no}`;
      const [inv] = await tx`SELECT * FROM public.distributor_inventory WHERE distributor_id = ${b.distributor_id} AND product_id = ${b.product_id} AND distributor_batch_no = ${distBatchNo} FOR UPDATE`;
      if (inv) {
        const na = Math.max(0, Number(inv.available_quantity) + delta);
        await tx`UPDATE public.distributor_inventory SET available_quantity = ${na}, stock_status = ${na > 0 ? "AVAILABLE" : "OUT_OF_STOCK"}, updated_date = NOW() WHERE id = ${inv.id}`;
      }
      await pushAuditLog(tx, user.company_id, user, "Stock Adjusted", `${b.batch_no} (${delta >= 0 ? "+" : ""}${delta}): ${reason}`);
      return [u];
    });
    return jsonResponse({ ...updated, expiry: dateStr(updated.expiry) });
  }

  // ── SCHEMES ───────────────────────────────────────────────────────────────
  if (path === "/dms/schemes" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      const sRows = await sql`SELECT * FROM public.schemes WHERE company_id = ${user.company_id} ORDER BY id DESC`;
      const spRows = sRows.length > 0 ? await sql`SELECT scheme_id, product_id FROM public.scheme_products WHERE scheme_id = ANY(${sRows.map((x) => x.id)})` : [];
      return jsonResponse(sRows.map((s) => ({ ...s, start: dateStr(s.start), end: dateStr(s.end), product_ids: spRows.filter((sp) => sp.scheme_id === s.id).map((sp) => sp.product_id) })));
    }
    requirePerm(user, "schemes:manage");
    const body = await parseJsonBody(req);
    const name = String(body.name || "").trim();
    const type = String(body.type || "PERCENT_DISCOUNT");
    const start = String(body.start || todayISO());
    const end = String(body.end || addDaysISO(todayISO(), 30));
    const productIds = Array.isArray(body.product_ids) ? body.product_ids.map((x) => parsePosInt(x, "product_ids")) : [];
    const ruleJson = (body.rule_json && typeof body.rule_json === "object") ? body.rule_json : { min_qty: 1 };
    const [created] = await sql.begin(async (tx) => {
      const [s] = await tx`INSERT INTO public.schemes (company_id, name, type, start, "end", rule_json, status) VALUES (${user.company_id}, ${name}, ${type}, ${start}, ${end}, ${tx.json(ruleJson as Record<string, unknown>)}, 'Active') RETURNING *`;
      for (const pid of productIds) {
        const [p] = await tx`SELECT id FROM public.products WHERE id = ${pid} AND company_id = ${user.company_id}`;
        if (p) await tx`INSERT INTO public.scheme_products (scheme_id, product_id) VALUES (${s.id}, ${pid}) ON CONFLICT DO NOTHING`;
      }
      return [s];
    });
    return jsonResponse({ ...created, start: dateStr(created.start), end: dateStr(created.end), product_ids: productIds }, 201);
  }

  const schemeToggleMatch = path.match(/^\/dms\/schemes\/(\d+)\/toggle$/);
  if (schemeToggleMatch && method === "PATCH") {
    const user = await requireAuth(req);
    requirePerm(user, "schemes:manage");
    const sid = Number(schemeToggleMatch[1]);
    const [s] = await sql`SELECT * FROM public.schemes WHERE id = ${sid} AND company_id = ${user.company_id}`;
    if (!s) throw new ApiError(404, "Scheme not found.");
    const next = s.status === "Active" ? "Inactive" : "Active";
    const [u] = await sql`UPDATE public.schemes SET status = ${next} WHERE id = ${sid} RETURNING *`;
    return jsonResponse({ ...u, start: dateStr(u.start), end: dateStr(u.end) });
  }

  // ── ORDERS ────────────────────────────────────────────────────────────────
  if (path === "/dms/orders" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      const typeFilter = url.searchParams.get("type");
      let rows = await sql`SELECT * FROM public.orders WHERE company_id = ${user.company_id} ORDER BY id DESC`;
      if (typeFilter === "P" || typeFilter === "S") rows = rows.filter((r) => r.type === typeFilter);
      if (user.role_name === "Distributor") rows = rows.filter((r) => r.distributor_id === user.linked_distributor_id);
      if (user.role_name === "Retailer") rows = rows.filter((r) => r.retailer_id === user.linked_retailer_id && r.type === "S");
      const items = rows.length > 0 ? await sql`SELECT * FROM public.order_items WHERE order_id = ANY(${rows.map((x) => x.id)}) ORDER BY id` : [];
      return jsonResponse(rows.map((o) => fmtOrder(o, items.filter((it) => it.order_id === o.id))));
    }

    const body = await parseJsonBody(req);
    const orderType = String(body.type || "P").toUpperCase();
    if (orderType !== "P" && orderType !== "S") throw new ApiError(400, "Order type must be P or S.");
    requirePerm(user, orderType === "P" ? "orders:primary_create" : ["orders:secondary_create", "orders:secondary_manage"]);

    const lines = Array.isArray(body.items) ? body.items : [];
    if (lines.length === 0) throw new ApiError(400, { items: "Add at least one product row." });

    let distId: number;
    let retId: number | null = null;
    if (orderType === "S") {
      if (user.role_name === "Retailer") {
        if (!user.linked_retailer_id) throw new ApiError(400, "Your Retailer account is not linked to a shop.");
        retId = user.linked_retailer_id;
      } else {
        retId = parsePosInt(body.retailer_id, "retailer_id");
      }
      const [ret] = await sql`SELECT r.id, r.distributor_id FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id WHERE r.id = ${retId} AND d.company_id = ${user.company_id}`;
      if (!ret) throw new ApiError(404, "Retailer not found.");
      distId = ret.distributor_id;
    } else {
      distId = await resolveDist(user, body.distributor_id);
    }

    const notes = String(body.notes || "").trim();
    const today = todayISO();
    const prefix = `${user.company_order_prefix || "ORD"}-${orderType}`;

    const result = await sql.begin(async (tx) => {
      let subtotal = 0, discountTotal = 0, taxTotal = 0;
      const appliedSchemes: string[] = [];
      const prepared: Array<{ product_id: number; qty: number; free_qty: number; rate: number; discount: number; tax: number }> = [];

      for (const line of lines) {
        const l = line as Record<string, unknown>;
        const qty = parsePosInt(l.qty, "qty");
        const pid = parsePosInt(l.product_id, "product_id");
        const [prod] = await tx`SELECT * FROM public.products WHERE id = ${pid} AND company_id = ${user.company_id}`;
        if (!prod) throw new ApiError(404, `Product ${pid} not found.`);
        const calc = await calcLine(user.company_id, prod, qty, orderType);
        subtotal += calc.rate * qty;
        discountTotal += calc.discount;
        taxTotal += calc.tax;
        if (calc.schemeName && !appliedSchemes.includes(calc.schemeName)) appliedSchemes.push(calc.schemeName);
        prepared.push({ product_id: pid, qty, free_qty: calc.freeQty, rate: calc.rate, discount: calc.discount, tax: calc.tax });
      }

      const total = subtotal - discountTotal + taxTotal;
      const orderNo = await nextDocNo(tx, "orders", user.company_id, prefix, 1001);
      const [order] = await tx`
        INSERT INTO public.orders (company_id, order_no, type, distributor_id, retailer_id, created_by_user_id, date, status, subtotal, discount_total, tax_total, total, scheme_applied_name, notes)
        VALUES (${user.company_id}, ${orderNo}, ${orderType}, ${distId}, ${retId}, ${user.id}, ${today}, 'Submitted', ${moneyStr(subtotal)}, ${moneyStr(discountTotal)}, ${moneyStr(taxTotal)}, ${moneyStr(total)}, ${appliedSchemes.join(", ")}, ${notes})
        RETURNING *`;
      const savedItems: Record<string, unknown>[] = [];
      for (const it of prepared) {
        const [si] = await tx`
          INSERT INTO public.order_items (order_id, product_id, qty, free_qty, rate, discount, tax)
          VALUES (${order.id}, ${it.product_id}, ${it.qty}, ${it.free_qty}, ${moneyStr(it.rate)}, ${moneyStr(it.discount)}, ${moneyStr(it.tax)})
          RETURNING *`;
        savedItems.push(si);
      }
      await pushAuditLog(tx, user.company_id, user, orderType === "P" ? "Primary Order Created" : "Secondary Order Created", `${orderNo} (${moneyStr(total)})`);
      return fmtOrder(order, savedItems);
    });
    return jsonResponse(result, 201);
  }

  const orderStatusMatch = path.match(/^\/dms\/orders\/(\d+)\/status$/);
  if (orderStatusMatch && method === "PATCH") {
    const user = await requireAuth(req);
    const oid = Number(orderStatusMatch[1]);
    const body = await parseJsonBody(req);
    const nextStatus = String(body.status || "");
    const [updated] = await sql.begin(async (tx) => {
      const [o] = await tx`SELECT * FROM public.orders WHERE id = ${oid} AND company_id = ${user.company_id} FOR UPDATE`;
      if (!o) throw new ApiError(404, "Order not found.");
      requirePerm(user, o.type === "P" ? "orders:primary_approve" : "orders:secondary_manage");
      if (!["Approved", "Dispatched", "Rejected", "Cancelled"].includes(nextStatus)) throw new ApiError(400, "Invalid order status.");
      const [u] = await tx`UPDATE public.orders SET status = ${nextStatus} WHERE id = ${oid} RETURNING *`;
      await pushAuditLog(tx, user.company_id, user, "Order Status Updated", `${o.order_no} -> ${nextStatus}`);
      return [u];
    });
    return jsonResponse(fmtOrder(updated, []));
  }

  const orderGrnMatch = path.match(/^\/dms\/orders\/(\d+)\/grn$/);
  if (orderGrnMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, "orders:primary_create");
    const oid = Number(orderGrnMatch[1]);
    const res = await sql.begin(async (tx) => {
      const [o] = await tx`SELECT * FROM public.orders WHERE id = ${oid} AND company_id = ${user.company_id} FOR UPDATE`;
      if (!o || o.type !== "P") throw new ApiError(404, "Primary order not found.");
      if (user.role_name === "Distributor" && user.linked_distributor_id !== o.distributor_id) throw new ApiError(403, "Not your order.");
      if (o.status !== "Dispatched" && o.status !== "Approved") throw new ApiError(400, "Order must be Approved or Dispatched to receive GRN.");
      const [dist] = await tx`SELECT * FROM public.distributors WHERE id = ${o.distributor_id}`;
      let [wh] = await tx`SELECT * FROM public.warehouses WHERE distributor_id = ${o.distributor_id} ORDER BY id LIMIT 1`;
      if (!wh) [wh] = await tx`INSERT INTO public.warehouses (distributor_id, name, location) VALUES (${o.distributor_id}, ${`${dist.name} Main Godown`}, ${dist.address || "Main"}) RETURNING *`;

      const items = await tx`SELECT * FROM public.order_items WHERE order_id = ${oid}`;
      const expiry = addDaysISO(todayISO(), 365);
      for (const it of items) {
        const totalQty = Number(it.qty) + Number(it.free_qty);
        const batchNo = `GRN-${o.id}-${it.product_id}`;
        await tx`
          INSERT INTO public.batches (warehouse_id, product_id, batch_no, expiry, qty)
          VALUES (${wh.id}, ${it.product_id}, ${batchNo}, ${expiry}, ${totalQty})
          ON CONFLICT (warehouse_id, product_id, batch_no) DO UPDATE SET qty = public.batches.qty + ${totalQty}`;
        const distBatchNo = `D${o.distributor_id}-${batchNo}`;
        const [inv] = await tx`SELECT * FROM public.distributor_inventory WHERE distributor_id = ${o.distributor_id} AND product_id = ${it.product_id} AND distributor_batch_no = ${distBatchNo} FOR UPDATE`;
        if (inv) {
          await tx`UPDATE public.distributor_inventory SET quantity_received = quantity_received + ${totalQty}, available_quantity = available_quantity + ${totalQty}, stock_status = 'AVAILABLE', updated_date = NOW() WHERE id = ${inv.id}`;
        } else {
          await tx`INSERT INTO public.distributor_inventory (distributor_id, product_id, source_warehouse_id, original_batch_no, warehouse_batch_no, source_distributor_batch_no, distributor_batch_no, quantity_received, quantity_sold, quantity_transferred_in, quantity_transferred_out, quantity_damaged, quantity_returned, reserved_quantity, available_quantity, expiry_date, stock_status, created_date, updated_date) VALUES (${o.distributor_id}, ${it.product_id}, ${wh.id}, ${batchNo}, ${batchNo}, '', ${distBatchNo}, ${totalQty}, 0, 0, 0, 0, 0, 0, ${totalQty}, ${expiry}, 'AVAILABLE', NOW(), NOW())`;
        }
      }

      const invNo = await nextDocNo(tx, "invoices", user.company_id, `${user.company_invoice_prefix || "INV"}-P`, 1001);
      const today = todayISO();
      const due = addDaysISO(today, user.company_default_credit_days || 30);
      const [invoice] = await tx`
        INSERT INTO public.invoices (company_id, order_id, order_type, distributor_id, retailer_id, party_name, invoice_no, date, due_date, subtotal, discount_total, tax_total, total, paid_amount, status)
        VALUES (${user.company_id}, ${o.id}, 'P', ${o.distributor_id}, NULL, ${dist.name}, ${invNo}, ${today}, ${due}, ${o.subtotal}, ${o.discount_total}, ${o.tax_total}, ${o.total}, '0.00', 'Unpaid')
        RETURNING *`;
      await tx`UPDATE public.orders SET status = 'Received' WHERE id = ${oid}`;
      await pushAuditLog(tx, user.company_id, user, "GRN Received", `${o.order_no} received -> ${invNo}`);
      return { invoice: fmtInv(invoice) };
    });
    return jsonResponse(res);
  }

  const orderBillMatch = path.match(/^\/dms\/orders\/(\d+)\/bill-dispatch$/);
  if (orderBillMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, ["orders:secondary_manage", "invoices:create"]);
    const oid = Number(orderBillMatch[1]);
    const res = await sql.begin(async (tx) => {
      const [o] = await tx`SELECT * FROM public.orders WHERE id = ${oid} AND company_id = ${user.company_id} FOR UPDATE`;
      if (!o || o.type !== "S") throw new ApiError(404, "Secondary order not found.");
      if (user.role_name === "Distributor" && user.linked_distributor_id !== o.distributor_id) throw new ApiError(403, "Not your order.");
      if (o.status !== "Submitted" && o.status !== "Approved") throw new ApiError(400, "Order is already billed or closed.");
      const [ret] = await tx`SELECT * FROM public.retailers WHERE id = ${o.retailer_id}`;
      const items = await tx`SELECT * FROM public.order_items WHERE order_id = ${oid}`;

      // FEFO stock deduction
      for (const it of items) {
        let remaining = Number(it.qty) + Number(it.free_qty);
        const batches = await tx`
          SELECT b.* FROM public.batches b
          JOIN public.warehouses w ON w.id = b.warehouse_id
          WHERE w.distributor_id = ${o.distributor_id} AND b.product_id = ${it.product_id} AND b.qty > 0
          ORDER BY b.expiry ASC, b.id ASC
          FOR UPDATE`;
        const totalAvail = batches.reduce((s, b) => s + Number(b.qty), 0);
        if (totalAvail < remaining) throw new ApiError(400, `Insufficient stock for product ID ${it.product_id} (need ${remaining}, have ${totalAvail}).`);
        for (const b of batches) {
          if (remaining <= 0) break;
          const take = Math.min(Number(b.qty), remaining);
          await tx`UPDATE public.batches SET qty = qty - ${take} WHERE id = ${b.id}`;
          const distBatchNo = `D${o.distributor_id}-${b.batch_no}`;
          const [inv] = await tx`SELECT * FROM public.distributor_inventory WHERE distributor_id = ${o.distributor_id} AND product_id = ${it.product_id} AND distributor_batch_no = ${distBatchNo} FOR UPDATE`;
          if (inv) {
            const na = Math.max(0, Number(inv.available_quantity) - take);
            await tx`UPDATE public.distributor_inventory SET quantity_sold = quantity_sold + ${take}, available_quantity = ${na}, stock_status = ${na > 0 ? "AVAILABLE" : "OUT_OF_STOCK"}, updated_date = NOW() WHERE id = ${inv.id}`;
          }
          remaining -= take;
        }
      }

      const invNo = await nextDocNo(tx, "invoices", user.company_id, `${user.company_invoice_prefix || "INV"}-S`, 1001);
      const today = todayISO();
      const due = addDaysISO(today, user.company_default_credit_days || 30);
      const [invoice] = await tx`
        INSERT INTO public.invoices (company_id, order_id, order_type, distributor_id, retailer_id, party_name, invoice_no, date, due_date, subtotal, discount_total, tax_total, total, paid_amount, status)
        VALUES (${user.company_id}, ${o.id}, 'S', ${o.distributor_id}, ${o.retailer_id}, ${ret.name}, ${invNo}, ${today}, ${due}, ${o.subtotal}, ${o.discount_total}, ${o.tax_total}, ${o.total}, '0.00', 'Unpaid')
        RETURNING *`;
      const [dispatch] = await tx`
        INSERT INTO public.dispatches (order_id, invoice_id, retailer_name, address, phone, vehicle, status, pod_note, delivered_at, driver_id)
        VALUES (${o.id}, ${invoice.id}, ${ret.name}, ${ret.address || ""}, ${ret.phone || ""}, '', 'Out for Delivery', '', NULL, NULL)
        RETURNING *`;
      await tx`UPDATE public.orders SET status = 'Dispatched' WHERE id = ${oid}`;
      await pushAuditLog(tx, user.company_id, user, "Order Billed & Dispatched", `${o.order_no} -> ${invNo}`);
      return { invoice: fmtInv(invoice), dispatch };
    });
    return jsonResponse(res);
  }

  // ── INVOICES & PAYMENTS ───────────────────────────────────────────────────
  if (path === "/dms/invoices" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["invoices:view", "payments:record", "reports:view"]);
    const rows = user.role_name === "Distributor" && user.linked_distributor_id
      ? await sql`SELECT * FROM public.invoices WHERE company_id = ${user.company_id} AND distributor_id = ${user.linked_distributor_id} ORDER BY id DESC`
      : await sql`SELECT * FROM public.invoices WHERE company_id = ${user.company_id} ORDER BY id DESC`;
    return jsonResponse(rows.map(fmtInv));
  }

  if (path === "/dms/payments" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    requirePerm(user, "payments:record");
    if (method === "GET") {
      const rows = await sql`SELECT p.* FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id WHERE i.company_id = ${user.company_id} ORDER BY p.id DESC`;
      return jsonResponse(rows.map((p) => ({ ...p, date: dateStr(p.date), amount: moneyStr(toNum(p.amount)) })));
    }
    const body = await parseJsonBody(req);
    const invId = parsePosInt(body.invoice_id, "invoice_id");
    const amount = toNum(body.amount, 0);
    if (amount <= 0) throw new ApiError(400, { amount: "Payment amount must be greater than 0." });
    const mode = String(body.mode || "Cash");
    const refNo = String(body.ref_no || "").trim();
    const [saved] = await sql.begin(async (tx) => {
      const [inv] = await tx`SELECT * FROM public.invoices WHERE id = ${invId} AND company_id = ${user.company_id} FOR UPDATE`;
      if (!inv) throw new ApiError(404, "Invoice not found.");
      const balance = toNum(inv.total) - toNum(inv.paid_amount);
      if (amount > balance + 0.01) throw new ApiError(400, { amount: `Payment exceeds balance (${moneyStr(balance)}).` });
      const newPaid = toNum(inv.paid_amount) + amount;
      const newStatus = newPaid >= toNum(inv.total) - 0.01 ? "Paid" : "Partial";
      const [p] = await tx`
        INSERT INTO public.payments (invoice_id, mode, amount, date, ref_no, recorded_by_user_id)
        VALUES (${invId}, ${mode}, ${moneyStr(amount)}, ${todayISO()}, ${refNo}, ${user.id}) RETURNING *`;
      await tx`UPDATE public.invoices SET paid_amount = ${moneyStr(newPaid)}, status = ${newStatus} WHERE id = ${invId}`;
      await pushAuditLog(tx, user.company_id, user, "Payment Recorded", `${inv.invoice_no}: ${moneyStr(amount)} (${mode})`);
      return [p];
    });
    return jsonResponse({ ...saved, date: dateStr(saved.date), amount: moneyStr(toNum(saved.amount)) }, 201);
  }

  // ── CLAIMS & CREDIT NOTES ─────────────────────────────────────────────────
  if (path === "/dms/claims" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    requirePerm(user, ["claims:create", "claims:approve"]);
    if (method === "GET") {
      const rows = user.role_name === "Distributor" && user.linked_distributor_id
        ? await sql`SELECT cl.* FROM public.claims cl JOIN public.distributors d ON d.id = cl.distributor_id WHERE d.company_id = ${user.company_id} AND cl.distributor_id = ${user.linked_distributor_id} ORDER BY cl.id DESC`
        : await sql`SELECT cl.* FROM public.claims cl JOIN public.distributors d ON d.id = cl.distributor_id WHERE d.company_id = ${user.company_id} ORDER BY cl.id DESC`;
      return jsonResponse(rows.map((c) => ({ ...c, date: dateStr(c.date), amount: moneyStr(toNum(c.amount)) })));
    }
    requirePerm(user, "claims:create");
    const body = await parseJsonBody(req);
    const did = await resolveDist(user, body.distributor_id);
    const amount = toNum(body.amount, 0);
    if (amount <= 0) throw new ApiError(400, { amount: "Claim amount must be greater than 0." });
    const [cl] = await sql`
      INSERT INTO public.claims (distributor_id, type, amount, date, status, reason, proof)
      VALUES (${did}, ${String(body.type || "Damaged")}, ${moneyStr(amount)}, ${todayISO()}, 'Pending', ${String(body.reason || "").trim()}, ${String(body.proof || "").trim()})
      RETURNING *`;
    return jsonResponse({ ...cl, date: dateStr(cl.date), amount: moneyStr(toNum(cl.amount)) }, 201);
  }

  const claimResolveMatch = path.match(/^\/dms\/claims\/(\d+)\/resolve$/);
  if (claimResolveMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, "claims:approve");
    const clId = Number(claimResolveMatch[1]);
    const body = await parseJsonBody(req);
    const decision = String(body.decision || "");
    if (decision !== "Approved" && decision !== "Rejected") throw new ApiError(400, "Decision must be Approved or Rejected.");
    const [updated] = await sql.begin(async (tx) => {
      const [cl] = await tx`SELECT cl.*, d.name AS dist_name FROM public.claims cl JOIN public.distributors d ON d.id = cl.distributor_id WHERE cl.id = ${clId} AND d.company_id = ${user.company_id} FOR UPDATE`;
      if (!cl) throw new ApiError(404, "Claim not found.");
      if (cl.status !== "Pending") throw new ApiError(400, "Claim already resolved.");
      const [u] = await tx`UPDATE public.claims SET status = ${decision} WHERE id = ${clId} RETURNING *`;
      if (decision === "Approved") {
        const noteNo = await nextDocNo(tx, "credit_notes", user.company_id, "CN", 1001);
        await tx`
          INSERT INTO public.credit_notes (company_id, note_no, invoice_id, claim_id, distributor_id, party_name, amount, date, reason)
          VALUES (${user.company_id}, ${noteNo}, NULL, ${clId}, ${cl.distributor_id}, ${cl.dist_name}, ${cl.amount}, ${todayISO()}, ${cl.reason})`;
      }
      await pushAuditLog(tx, user.company_id, user, `Claim ${decision}`, `Claim #${clId} (${moneyStr(toNum(cl.amount))})`);
      return [u];
    });
    return jsonResponse({ ...updated, date: dateStr(updated.date), amount: moneyStr(toNum(updated.amount)) });
  }

  if (path === "/dms/credit-notes" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["credit_notes:view", "claims:approve"]);
    const rows = await sql`SELECT * FROM public.credit_notes WHERE company_id = ${user.company_id} ORDER BY id DESC`;
    return jsonResponse(rows.map((cn) => ({ ...cn, date: dateStr(cn.date), amount: moneyStr(toNum(cn.amount)) })));
  }

  // ── DISPATCHES ────────────────────────────────────────────────────────────
  if (path === "/dms/dispatches" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["dispatches:view", "dispatches:update"]);
    const rows = await sql`SELECT dp.*, o.order_no, inv.invoice_no, inv.total AS invoice_total FROM public.dispatches dp JOIN public.orders o ON o.id = dp.order_id JOIN public.invoices inv ON inv.id = dp.invoice_id WHERE o.company_id = ${user.company_id} ORDER BY dp.id DESC`;
    return jsonResponse(rows.map((dp) => ({ ...dp, delivered_at: dp.delivered_at ? dateStr(dp.delivered_at) : null, invoice_total: moneyStr(toNum(dp.invoice_total)) })));
  }

  const dpActionMatch = path.match(/^\/dms\/dispatches\/(\d+)\/(deliver|fail)$/);
  if (dpActionMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, "dispatches:update");
    const dpId = Number(dpActionMatch[1]);
    const action = dpActionMatch[2];
    const body = await parseJsonBody(req);
    const note = String(body.pod_note || body.reason || "").trim();
    if (!note) throw new ApiError(400, action === "deliver" ? "POD note is required." : "Failure reason is required.");
    const [updated] = await sql.begin(async (tx) => {
      const [dp] = await tx`SELECT dp.* FROM public.dispatches dp JOIN public.orders o ON o.id = dp.order_id WHERE dp.id = ${dpId} AND o.company_id = ${user.company_id} FOR UPDATE`;
      if (!dp) throw new ApiError(404, "Dispatch not found.");
      const nextStatus = action === "deliver" ? "Delivered" : "Failed";
      const deliveredAt = action === "deliver" ? todayISO() : null;
      const [u] = await tx`UPDATE public.dispatches SET status = ${nextStatus}, pod_note = ${note}, delivered_at = ${deliveredAt}, driver_id = ${user.id} WHERE id = ${dpId} RETURNING *`;
      if (action === "deliver") await tx`UPDATE public.orders SET status = 'Delivered' WHERE id = ${dp.order_id}`;
      await pushAuditLog(tx, user.company_id, user, `Delivery ${nextStatus}`, `${dp.retailer_name}: ${note}`);
      return [u];
    });
    return jsonResponse({ ...updated, delivered_at: updated.delivered_at ? dateStr(updated.delivered_at) : null });
  }

  // ── AUDIT LOGS & REPORTS ──────────────────────────────────────────────────
  if (path === "/dms/audit-logs" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["settings:manage", "reports:view"]);
    const rows = await sql`SELECT * FROM public.audit_logs WHERE company_id = ${user.company_id} ORDER BY id DESC LIMIT 100`;
    return jsonResponse(rows.map((al) => ({ ...al, date: dateStr(al.date), created_at: tsStr(al.created_at) })));
  }

  if (path === "/dms/reports/summary" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, "reports:view");
    const [sales] = await sql`SELECT COALESCE(SUM(total), 0) AS total_sales, COALESCE(SUM(paid_amount), 0) AS total_collected FROM public.invoices WHERE company_id = ${user.company_id}`;
    return jsonResponse({
      total_sales: moneyStr(toNum(sales.total_sales)),
      total_collected: moneyStr(toNum(sales.total_collected)),
      pending_dues: moneyStr(toNum(sales.total_sales) - toNum(sales.total_collected)),
    });
  }

  // ── DISTRIBUTOR-TO-DISTRIBUTOR TRANSFERS ──────────────────────────────────
  if (path === "/dms/transfers/inventory" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["stock:view", "stock:manage"]);
    const rows = await sql`SELECT di.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku, t.region, t.city FROM public.distributor_inventory di JOIN public.distributors d ON d.id = di.distributor_id JOIN public.territories t ON t.id = d.territory_id JOIN public.products p ON p.id = di.product_id WHERE d.company_id = ${user.company_id} ORDER BY di.expiry_date, di.id`;
    return jsonResponse(rows.map(fmtInvRow));
  }

  if (path === "/dms/transfers/stock-board" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["stock:view", "stock:manage"]);
    const reqDistId = await resolveDist(user, url.searchParams.get("distributor_id"));
    const prodFilter = url.searchParams.get("product_id");
    const [myDist] = await sql`SELECT d.id, t.region, t.city FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id WHERE d.id = ${reqDistId} AND d.company_id = ${user.company_id}`;
    if (!myDist) throw new ApiError(404, "Distributor not found.");
    let rows = await sql`
      SELECT di.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku, t.region, t.city
      FROM public.distributor_inventory di
      JOIN public.distributors d ON d.id = di.distributor_id
      JOIN public.territories t ON t.id = d.territory_id
      JOIN public.products p ON p.id = di.product_id
      WHERE d.company_id = ${user.company_id}
        AND d.id <> ${reqDistId}
        AND d.status = 'Active'
        AND lower(t.region) = lower(${myDist.region})
        AND lower(t.city) = lower(${myDist.city})
        AND di.available_quantity > 0
      ORDER BY di.expiry_date, di.id`;
    if (prodFilter && /^\d+$/.test(prodFilter)) rows = rows.filter((r) => Number(r.product_id) === Number(prodFilter));
    return jsonResponse(rows.map(fmtInvRow));
  }

  if (path === "/dms/transfers/demands" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["stock:view", "stock:manage"]);
      const rows = await sql`SELECT dd.*, d.name AS distributor_name, p.name AS product_name, p.sku AS product_sku FROM public.distributor_demands dd JOIN public.distributors d ON d.id = dd.distributor_id JOIN public.products p ON p.id = dd.product_id WHERE d.company_id = ${user.company_id} ORDER BY dd.id DESC`;
      return jsonResponse(rows.map((d) => ({ ...d, requested_date: dateStr(d.requested_date), required_by_date: d.required_by_date ? dateStr(d.required_by_date) : null })));
    }
    requirePerm(user, "stock:manage");
    const body = await parseJsonBody(req);
    const did = await resolveDist(user, body.distributor_id);
    const pid = parsePosInt(body.product_id, "product_id");
    const qty = parsePosInt(body.required_quantity, "required_quantity");
    const priority = ["LOW", "MEDIUM", "HIGH"].includes(String(body.priority || "MEDIUM")) ? String(body.priority || "MEDIUM") : "MEDIUM";
    const [d] = await sql`
      INSERT INTO public.distributor_demands (distributor_id, product_id, required_quantity, fulfilled_quantity, remaining_quantity, priority, demand_status, requested_date, required_by_date, created_by_user_id)
      VALUES (${did}, ${pid}, ${qty}, 0, ${qty}, ${priority}, 'OPEN', ${todayISO()}, ${body.required_by_date || null}, ${user.id})
      RETURNING *`;
    return jsonResponse({ ...d, requested_date: dateStr(d.requested_date) }, 201);
  }

  if (path === "/dms/transfers/requests" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    if (method === "GET") {
      requirePerm(user, ["stock:view", "stock:manage"]);
      const rows = await sql`SELECT tr.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name FROM public.distributor_transfers tr JOIN public.distributors fd ON fd.id = tr.from_distributor_id JOIN public.distributors td ON td.id = tr.to_distributor_id JOIN public.products p ON p.id = tr.product_id WHERE fd.company_id = ${user.company_id} ORDER BY tr.id DESC`;
      return jsonResponse(rows.map(fmtTransfer));
    }
    requirePerm(user, "stock:manage");
    const body = await parseJsonBody(req);
    const toDistId = await resolveDist(user, body.to_distributor_id);
    const srcInvId = parsePosInt(body.source_inventory_id, "source_inventory_id");
    const reqQty = parsePosInt(body.requested_quantity, "requested_quantity");
    const demandId = body.demand_id ? parsePosInt(body.demand_id, "demand_id") : null;
    const remarks = String(body.remarks || "").trim();

    const [created] = await sql.begin(async (tx) => {
      const [srcInv] = await tx`
        SELECT di.*, d.company_id, d.status AS dist_status, t.region, t.city
        FROM public.distributor_inventory di JOIN public.distributors d ON d.id = di.distributor_id JOIN public.territories t ON t.id = d.territory_id
        WHERE di.id = ${srcInvId} AND d.company_id = ${user.company_id} FOR UPDATE`;
      if (!srcInv) throw new ApiError(404, "Source inventory lot not found.");
      if (srcInv.distributor_id === toDistId) throw new ApiError(400, "Cannot transfer stock to the same distributor.");
      const [toDist] = await tx`SELECT d.id, t.region, t.city FROM public.distributors d JOIN public.territories t ON t.id = d.territory_id WHERE d.id = ${toDistId} AND d.company_id = ${user.company_id}`;
      if (!toDist) throw new ApiError(404, "Destination distributor not found.");
      if (String(srcInv.region).toLowerCase() !== String(toDist.region).toLowerCase() || String(srcInv.city).toLowerCase() !== String(toDist.city).toLowerCase()) {
        throw new ApiError(400, "Transfers are strictly allowed only within the same region and city.");
      }
      if (reqQty > Number(srcInv.available_quantity)) throw new ApiError(400, "Requested quantity exceeds available stock.");

      const [tr] = await tx`
        INSERT INTO public.distributor_transfers (from_distributor_id, to_distributor_id, demand_id, product_id, source_inventory_id, destination_inventory_id, original_batch_no, source_distributor_batch, destination_distributor_batch, requested_quantity, available_quantity, transfer_quantity, remaining_demand, transfer_status, requested_by_user_id, requested_date, remarks)
        VALUES (${srcInv.distributor_id}, ${toDistId}, ${demandId}, ${srcInv.product_id}, ${srcInvId}, NULL, ${srcInv.original_batch_no}, ${srcInv.distributor_batch_no}, '', ${reqQty}, ${srcInv.available_quantity}, ${reqQty}, 0, 'REQUESTED', ${user.id}, NOW(), ${remarks})
        RETURNING *`;
      await tx`
        INSERT INTO public.distributor_transfer_logs (transfer_id, from_distributor_id, to_distributor_id, product_id, action, batch_no, quantity, previous_source_quantity, new_source_quantity, previous_destination_quantity, new_destination_quantity, action_by_user_id, action_date, remarks)
        VALUES (${tr.id}, ${tr.from_distributor_id}, ${tr.to_distributor_id}, ${tr.product_id}, 'REQUESTED', ${srcInv.distributor_batch_no}, ${reqQty}, ${srcInv.available_quantity}, ${srcInv.available_quantity}, 0, 0, ${user.id}, NOW(), ${remarks})`;
      return [tr];
    });
    return jsonResponse(fmtTransfer(created), 201);
  }

  const trActMatch = path.match(/^\/dms\/transfers\/requests\/(\d+)\/(approve|complete|reject|cancel)$/);
  if (trActMatch && method === "POST") {
    const user = await requireAuth(req);
    requirePerm(user, "stock:manage");
    const trId = Number(trActMatch[1]);
    const act = trActMatch[2];
    const body = await parseJsonBody(req);
    const remarks = String(body.remarks || "").trim();

    const [updated] = await sql.begin(async (tx) => {
      const [tr] = await tx`SELECT tr.* FROM public.distributor_transfers tr JOIN public.distributors d ON d.id = tr.from_distributor_id WHERE tr.id = ${trId} AND d.company_id = ${user.company_id} FOR UPDATE`;
      if (!tr) throw new ApiError(404, "Transfer request not found.");

      if (act === "approve") {
        if (tr.transfer_status !== "REQUESTED") throw new ApiError(400, "Only REQUESTED transfers can be approved.");
        const [u] = await tx`UPDATE public.distributor_transfers SET transfer_status = 'APPROVED', approved_by_user_id = ${user.id}, approved_date = NOW(), remarks = ${remarks || tr.remarks} WHERE id = ${trId} RETURNING *`;
        return [u];
      }
      if (act === "reject" || act === "cancel") {
        if (tr.transfer_status !== "REQUESTED" && tr.transfer_status !== "APPROVED") throw new ApiError(400, "Transfer cannot be closed in this state.");
        const ns = act === "reject" ? "REJECTED" : "CANCELLED";
        const [u] = await tx`UPDATE public.distributor_transfers SET transfer_status = ${ns}, remarks = ${remarks || tr.remarks} WHERE id = ${trId} RETURNING *`;
        return [u];
      }
      // complete
      if (tr.transfer_status !== "APPROVED") throw new ApiError(400, "Only APPROVED transfers can be completed.");
      const [srcInv] = await tx`SELECT * FROM public.distributor_inventory WHERE id = ${tr.source_inventory_id} FOR UPDATE`;
      const tq = Number(tr.transfer_quantity);
      const prevSrc = Number(srcInv.available_quantity);
      if (prevSrc < tq) throw new ApiError(400, "Insufficient source stock to complete transfer.");
      const newSrc = prevSrc - tq;
      await tx`UPDATE public.distributor_inventory SET quantity_transferred_out = quantity_transferred_out + ${tq}, available_quantity = ${newSrc}, stock_status = ${newSrc > 0 ? "AVAILABLE" : "OUT_OF_STOCK"}, updated_date = NOW() WHERE id = ${srcInv.id}`;

      const destBatchNo = `D${tr.to_distributor_id}-${tr.original_batch_no}`;
      let [destWh] = await tx`SELECT * FROM public.warehouses WHERE distributor_id = ${tr.to_distributor_id} ORDER BY id LIMIT 1`;
      if (!destWh) [destWh] = await tx`INSERT INTO public.warehouses (distributor_id, name, location) VALUES (${tr.to_distributor_id}, 'Main Godown', 'Default') RETURNING *`;
      await tx`
        INSERT INTO public.batches (warehouse_id, product_id, batch_no, expiry, qty)
        VALUES (${destWh.id}, ${tr.product_id}, ${tr.original_batch_no}, ${srcInv.expiry_date}, ${tq})
        ON CONFLICT (warehouse_id, product_id, batch_no) DO UPDATE SET qty = public.batches.qty + ${tq}`;

      const [existingDest] = await tx`SELECT * FROM public.distributor_inventory WHERE distributor_id = ${tr.to_distributor_id} AND product_id = ${tr.product_id} AND distributor_batch_no = ${destBatchNo} FOR UPDATE`;
      let destInvId: number;
      let prevDest = 0;
      if (existingDest) {
        prevDest = Number(existingDest.available_quantity);
        await tx`UPDATE public.distributor_inventory SET quantity_transferred_in = quantity_transferred_in + ${tq}, available_quantity = ${prevDest + tq}, stock_status = 'AVAILABLE', updated_date = NOW() WHERE id = ${existingDest.id}`;
        destInvId = existingDest.id;
      } else {
        const [di] = await tx`INSERT INTO public.distributor_inventory (distributor_id, product_id, source_warehouse_id, original_batch_no, warehouse_batch_no, source_distributor_batch_no, distributor_batch_no, quantity_received, quantity_sold, quantity_transferred_in, quantity_transferred_out, quantity_damaged, quantity_returned, reserved_quantity, available_quantity, expiry_date, stock_status, created_date, updated_date) VALUES (${tr.to_distributor_id}, ${tr.product_id}, ${destWh.id}, ${tr.original_batch_no}, ${tr.original_batch_no}, ${srcInv.distributor_batch_no}, ${destBatchNo}, 0, 0, ${tq}, 0, 0, 0, 0, ${tq}, ${srcInv.expiry_date}, 'AVAILABLE', NOW(), NOW()) RETURNING id`;
        destInvId = di.id;
      }
      if (tr.demand_id) {
        const [dm] = await tx`SELECT * FROM public.distributor_demands WHERE id = ${tr.demand_id} FOR UPDATE`;
        if (dm) {
          const nf = Number(dm.fulfilled_quantity) + tq;
          const nr = Math.max(0, Number(dm.required_quantity) - nf);
          await tx`UPDATE public.distributor_demands SET fulfilled_quantity = ${nf}, remaining_quantity = ${nr}, demand_status = ${nr === 0 ? "FULFILLED" : "PARTIALLY_FULFILLED"}, updated_by_user_id = ${user.id} WHERE id = ${dm.id}`;
        }
      }
      const [u] = await tx`UPDATE public.distributor_transfers SET transfer_status = 'COMPLETED', destination_inventory_id = ${destInvId}, destination_distributor_batch = ${destBatchNo}, completed_by_user_id = ${user.id}, completed_date = NOW() WHERE id = ${trId} RETURNING *`;
      await tx`INSERT INTO public.distributor_transfer_logs (transfer_id, from_distributor_id, to_distributor_id, product_id, action, batch_no, quantity, previous_source_quantity, new_source_quantity, previous_destination_quantity, new_destination_quantity, action_by_user_id, action_date, remarks) VALUES (${trId}, ${tr.from_distributor_id}, ${tr.to_distributor_id}, ${tr.product_id}, 'COMPLETED', ${destBatchNo}, ${tq}, ${prevSrc}, ${newSrc}, ${prevDest}, ${prevDest + tq}, ${user.id}, NOW(), ${remarks})`;
      return [u];
    });
    return jsonResponse(fmtTransfer(updated));
  }

  if (path === "/dms/transfers/logs" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["stock:view", "stock:manage"]);
    const rows = await sql`SELECT tl.*, fd.name AS from_distributor_name, td.name AS to_distributor_name, p.name AS product_name, u.name AS action_by_name FROM public.distributor_transfer_logs tl JOIN public.distributors fd ON fd.id = tl.from_distributor_id JOIN public.distributors td ON td.id = tl.to_distributor_id JOIN public.products p ON p.id = tl.product_id JOIN public.users u ON u.id = tl.action_by_user_id WHERE fd.company_id = ${user.company_id} ORDER BY tl.id DESC`;
    return jsonResponse(rows.map((l) => ({ ...l, action_date: tsStr(l.action_date) })));
  }

  return null;
}
