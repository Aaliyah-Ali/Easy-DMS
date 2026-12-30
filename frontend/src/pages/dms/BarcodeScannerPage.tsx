import React, { useMemo, useRef, useState } from 'react';
import {
  ScanBarcode,
  Camera,
  Keyboard,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  PackageCheck,
  Receipt,
  Plus,
  Minus,
  Printer,
  Truck,
  History,
  Info,
  X,
} from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import type { PaymentMode } from '../../types/schema';
import { addDaysISO, daysBetween, formatMoney, todayISO } from '../../services/api';
import {
  getRoleScannerConfig,
  getSampleCodesForRole,
  lookupBarcodeForRole,
  normalizeBarcode,
  type BarcodeLookupResult,
  type ScanBadgeStatus,
} from '../../utils/barcodeLookup';
import { BarcodeCameraScanner } from '../../components/BarcodeCameraScanner';
import {
  Button,
  Card,
  Field,
  OrderSteps,
  PageHeader,
  StatusBadge,
  inputCls,
} from '../../components/ui';

interface SessionScanEntry {
  id: string;
  code: string;
  source: 'camera' | 'manual';
  status: ScanBadgeStatus;
  reason: string;
  time: string;
}

const STATUS_BANNER_STYLE: Record<
  ScanBadgeStatus,
  { wrap: string; icon: React.ElementType; title: string }
> = {
  'Barcode Found': {
    wrap: 'bg-emerald-50 border-emerald-300 text-emerald-950',
    icon: CheckCircle2,
    title: 'Barcode Found',
  },
  'Barcode Not Registered': {
    wrap: 'bg-red-50 border-red-300 text-red-950',
    icon: XCircle,
    title: 'Barcode Not Registered',
  },
  'Product Unavailable': {
    wrap: 'bg-amber-50 border-amber-300 text-amber-950',
    icon: AlertTriangle,
    title: 'Product Unavailable',
  },
  'No Stock Available': {
    wrap: 'bg-orange-50 border-orange-300 text-orange-950',
    icon: AlertTriangle,
    title: 'No Stock Available',
  },
  'Order Not Found': {
    wrap: 'bg-red-50 border-red-300 text-red-950',
    icon: XCircle,
    title: 'Order Not Found',
  },
  'Invoice Not Found': {
    wrap: 'bg-red-50 border-red-300 text-red-950',
    icon: XCircle,
    title: 'Invoice Not Found',
  },
  'Already Delivered': {
    wrap: 'bg-emerald-50 border-emerald-300 text-emerald-950',
    icon: CheckCircle2,
    title: 'Already Delivered',
  },
  'Unauthorized Action': {
    wrap: 'bg-red-50 border-red-300 text-red-950',
    icon: ShieldAlert,
    title: 'Unauthorized Action',
  },
  'Invalid Input': {
    wrap: 'bg-amber-50 border-amber-300 text-amber-950',
    icon: AlertTriangle,
    title: 'Invalid Input',
  },
};

export const BarcodeScannerPage: React.FC = () => {
  const {
    db,
    currentUser,
    currentRole,
    can,
    notify,
    setPrintInvoice,
    calcLineWithScheme,
    addStockBatch,
    adjustBatchQty,
    updatePrimaryOrderStatus,
    receivePrimaryOrderGRN,
    createSecondaryOrder,
    billAndDispatchSecondaryOrder,
    recordPayment,
    markDispatchDelivered,
    markDispatchFailed,
  } = useDms();

  const inputRef = useRef<HTMLInputElement>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [activeQuery, setActiveQuery] = useState<{ code: string; source: 'camera' | 'manual' } | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<SessionScanEntry[]>([]);

  // Role-specific interactive form states (explicit confirmation only)
  const [verifiedItemIds, setVerifiedItemIds] = useState<Record<string, boolean>>({});
  const [orderQty, setOrderQty] = useState<number>(5);
  const [orderRetailerId, setOrderRetailerId] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState<string>('');
  const [orderSuccessMsg, setOrderSuccessMsg] = useState<string | null>(null);
  const [paymentSuccessMsg, setPaymentSuccessMsg] = useState<string | null>(null);

  // Distributor add-batch form state
  const [showAddBatch, setShowAddBatch] = useState(false);
  const [batchNoInput, setBatchNoInput] = useState('');
  const [batchExpiryInput, setBatchExpiryInput] = useState(addDaysISO(todayISO(), 365));
  const [batchQtyInput, setBatchQtyInput] = useState(20);

  // Accountant payment form state
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMode, setPayMode] = useState<PaymentMode | ''>('');
  const [payRef, setPayRef] = useState<string>('');

  // Delivery POD / Failed form state
  const [podMode, setPodMode] = useState<'none' | 'deliver' | 'fail'>('none');
  const [podNote, setPodNote] = useState('');

  const sampleCodes = useMemo(() => {
    if (!currentUser || !currentRole) return [];
    return getSampleCodesForRole(db, currentUser, currentRole);
  }, [db, currentUser, currentRole]);

  const salesmanRetailers = useMemo(() => {
    if (!currentUser || currentRole !== 'salesman') return db.retailers;
    const myBeatIds = db.beats
      .filter((b) => b.salesman_id === currentUser.id)
      .map((b) => b.id);
    const myDistId = currentUser.linked_entity_id;
    return db.retailers.filter(
      (r) =>
        (!myDistId || r.distributor_id === myDistId) &&
        (myBeatIds.length === 0 || myBeatIds.includes(r.beat_id))
    );
  }, [db.beats, db.retailers, currentUser, currentRole]);

  // Recompute lookup dynamically from live `db` so actions (GRN, billing, payment, POD) update the panel immediately
  const lookupResult: BarcodeLookupResult | null = useMemo(() => {
    if (!activeQuery || !currentUser || !currentRole) return null;
    return lookupBarcodeForRole(db, currentUser, currentRole, activeQuery.code);
  }, [db, currentUser, currentRole, activeQuery]);

  if (!currentUser || !currentRole) return null;

  const roleConfig = getRoleScannerConfig(currentRole);

  const executeLookup = (rawCode: string, source: 'camera' | 'manual') => {
    const normalized = normalizeBarcode(rawCode);
    const res = lookupBarcodeForRole(db, currentUser, currentRole, rawCode);

    if (activeQuery && normalized && activeQuery.code === normalized) {
      setDuplicateNotice(`Duplicate scan detected for "${normalized}". Showing latest database record.`);
    } else {
      setDuplicateNotice(null);
    }

    setBarcodeInput(rawCode.trim());
    setActiveQuery({ code: normalized || rawCode.trim(), source });
    setVerifiedItemIds({});
    setPodMode('none');
    setPodNote('');
    setShowAddBatch(false);
    setOrderSuccessMsg(null);
    setPaymentSuccessMsg(null);
    setOrderRetailerId('');
    setPayMode('');

    if (res.payload?.kind === 'invoice') {
      setPayAmount(res.payload.outstandingBalance);
      setPayRef('');
    }

    if (res.status === 'Barcode Found' || res.status === 'Already Delivered') {
      notify(res.reason, 'ok');
    } else {
      notify(`${res.status}: ${res.reason}`, 'error');
    }

    if (normalized) {
      const entry: SessionScanEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code: normalized,
        source,
        status: res.status,
        reason: res.reason,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
      setHistory((prev) => [entry, ...prev.slice(0, 9)]);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeLookup(barcodeInput, 'manual');
  };

  const handleClear = () => {
    setBarcodeInput('');
    setActiveQuery(null);
    setDuplicateNotice(null);
    setVerifiedItemIds({});
    setPodMode('none');
    setOrderSuccessMsg(null);
    setPaymentSuccessMsg(null);
    setOrderRetailerId('');
    setPayMode('');
    inputRef.current?.focus();
  };

  const toggleVerifyItem = (itemId: string) => {
    setVerifiedItemIds((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const bannerMeta = lookupResult ? STATUS_BANNER_STYLE[lookupResult.status] : null;
  const BannerIcon = bannerMeta?.icon ?? Info;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Barcode Scanner"
        subtitle={roleConfig.subtitle}
      />

      {/* Side-by-Side Options: Enter Barcode Manually & Scan Using Camera */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
        <Card className="flex flex-col justify-between space-y-3">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <Keyboard className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Enter Barcode Manually</h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  Type, paste, or scan with a USB / handheld barcode scanner.
                </p>
              </div>
            </div>

            <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder={roleConfig.placeholder}
                  aria-label="Barcode or Reference Input"
                  className={`${inputCls} pr-9 font-mono`}
                />
                {barcodeInput && (
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="Clear barcode input"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <Button type="submit" variant="success" className="shrink-0">
                <Search className="w-4 h-4" />
                Search
              </Button>
            </form>
          </div>

          <div className="space-y-2 pt-1 border-t border-slate-100">
            <p className="text-xs sm:text-sm text-slate-600">{roleConfig.supportedHint}</p>
            {sampleCodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-500">Quick test:</span>
                {sampleCodes.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => executeLookup(s.code, 'manual')}
                    className="px-2.5 py-0.5 rounded-md bg-slate-100 hover:bg-emerald-50 border border-slate-300 hover:border-emerald-400 text-xs sm:text-sm font-mono font-semibold text-slate-700 hover:text-emerald-900 transition"
                    title={`Test ${s.label} (${s.code})`}
                  >
                    {s.code}
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Scan Using Camera</h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Open your device camera for live barcode &amp; QR scanning.
              </p>
            </div>
          </div>
          <BarcodeCameraScanner onDetected={(code) => executeLookup(code, 'camera')} />
        </Card>
      </div>

      {/* Scanner Result Panel */}
      {lookupResult && bannerMeta && (
        <Card className="space-y-4">
          <div className={`rounded-xl border-2 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${bannerMeta.wrap}`}>
            <div className="flex items-start gap-2.5">
              <BannerIcon className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold">{bannerMeta.title}</span>
                  <span className="px-2 py-0.5 rounded bg-white/70 border border-current/20 font-mono text-xs font-bold">
                    {lookupResult.code}
                  </span>
                  <span className="text-xs opacity-75">
                    via {activeQuery?.source === 'camera' ? 'Camera' : 'Manual Entry'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm mt-0.5">{lookupResult.reason}</p>
              </div>
            </div>
            <Button type="button" variant="outline" onClick={handleClear} className="shrink-0">
              Clear Result
            </Button>
          </div>

          {duplicateNotice && (
            <div className="text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
              {duplicateNotice}
            </div>
          )}

          {/* ── PAYLOAD: PRODUCT ─────────────────────────────────────────── */}
          {lookupResult.payload?.kind === 'product' && (() => {
            const pData = lookupResult.payload;
            const prod = pData.product;
            const isRetailer = currentRole === 'retailer';
            const isDistributor = currentRole === 'distributor';
            const isSalesman = currentRole === 'salesman';
            const isManager = currentRole === 'company_manager';
            const isAdmin = currentRole === 'super_admin';

            const canPlaceRetailerOrder =
              (isRetailer && can('orders:secondary_create')) ||
              (isSalesman && can('orders:secondary_create'));

            const orderCalc = canPlaceRetailerOrder
              ? calcLineWithScheme(prod, Math.max(1, Number(orderQty || 1)), 'S')
              : null;

            return (
              <div className="space-y-4">
                {/* Core Product Header & Metadata */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">{prod.name}</h3>
                      <StatusBadge status={prod.status} />
                      {!isRetailer && pData.totalAvailableQty !== undefined && pData.totalAvailableQty <= prod.reorder_level && (
                        <StatusBadge status="Low Stock" />
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1">
                      Product ID: <strong className="font-mono text-slate-900">{prod.id}</strong> · Barcode / SKU:{' '}
                      <strong className="font-mono text-slate-900">{prod.sku}</strong> · Category:{' '}
                      <strong>{pData.category?.name ?? prod.category_id}</strong>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Unit: {prod.unit} ({prod.pack_size}) · HSN: {prod.hsn} · GST: {prod.tax_rate}%
                    </p>
                  </div>

                  {/* Applicable Pricing */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 shrink-0">
                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-center">
                      <p className="text-[11px] font-semibold text-slate-500">MRP</p>
                      <p className="text-sm font-bold tabular-nums">{formatMoney(prod.mrp)}</p>
                    </div>
                    {(isAdmin || isManager || isDistributor) && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-center">
                        <p className="text-[11px] font-semibold text-slate-500">Dist Rate (PTS)</p>
                        <p className="text-sm font-bold tabular-nums">{formatMoney(prod.pts)}</p>
                      </div>
                    )}
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5 text-center">
                      <p className="text-[11px] font-semibold text-emerald-800">
                        {isRetailer ? 'Your Price (PTR)' : 'Shop Rate (PTR)'}
                      </p>
                      <p className="text-sm font-extrabold text-emerald-900 tabular-nums">{formatMoney(prod.ptr)}</p>
                    </div>
                  </div>
                </div>

                {/* Retailer-safe availability summary */}
                {isRetailer && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-500">Order Availability</p>
                      <p className={`text-base font-bold mt-0.5 ${pData.isAvailableForOrder ? 'text-emerald-800' : 'text-red-700'}`}>
                        {pData.isAvailableForOrder ? 'Available for Ordering' : 'Currently Unavailable / Out of Stock'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-500">Active Offers</p>
                      {pData.activeSchemes.length > 0 ? (
                        <ul className="text-xs font-semibold text-emerald-800 mt-0.5 space-y-0.5">
                          {pData.activeSchemes.map((s) => (
                            <li key={s.id}>• {s.name}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-600 mt-0.5">No active offer on this item.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Non-retailer Stock KPIs (Available Qty & Reorder Level) */}
                {!isRetailer && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                      <p className="text-xs font-semibold text-emerald-900">Available Qty</p>
                      <p className="text-xl font-extrabold text-emerald-950 tabular-nums">
                        {pData.totalAvailableQty ?? 0}{' '}
                        <span className="text-xs font-semibold">{prod.unit}</span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-600">Reorder Level</p>
                      <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                        {prod.reorder_level}{' '}
                        <span className="text-xs font-semibold">{prod.unit}</span>
                      </p>
                    </div>
                  </div>
                )}

                {/* ROLE 1 & 2: Distributor Stock Breakdown (Super Admin & Company Manager) */}
                {(isAdmin || isManager) && pData.distributorBreakdown && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">
                        Stock Across Distributors &amp; Warehouses
                      </h4>
                      <span className="text-xs font-semibold text-slate-600">
                        Company: <strong className="text-slate-900">{db.settings.company_name}</strong>
                      </span>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[580px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                          <tr>
                            <th className="py-2 px-3">Distributor</th>
                            <th className="py-2 px-3">Stock Area / Warehouse</th>
                            <th className="py-2 px-3">Territory</th>
                            <th className="py-2 px-3">Available Batches</th>
                            <th className="py-2 px-3 text-right">Available</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pData.distributorBreakdown.map((row) => (
                            <tr key={row.warehouse.id} className="border-b border-slate-100 last:border-0">
                              <td className="py-2 px-3 font-semibold text-slate-900">
                                {row.distributor.name}
                                <span className="block text-xs font-normal text-slate-500">
                                  {row.distributor.code}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-700">
                                <div className="font-medium">{row.warehouse.name}</div>
                                <div className="text-xs text-slate-500">{row.warehouse.location}</div>
                              </td>
                              <td className="py-2 px-3 text-slate-700">
                                {row.territory ? `${row.territory.name} (${row.territory.region})` : '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-700">
                                {row.batches.length > 0 ? (
                                  <div className="space-y-0.5">
                                    {row.batches.map((b) => (
                                      <div key={b.id} className="font-mono text-xs">
                                        {b.batch_no} (Exp: {b.expiry}) — <strong>{b.qty}</strong>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">No batches</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-bold tabular-nums">
                                {row.totalQty} {prod.unit}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* ROLE 1: Super Admin Monitoring Activity Log */}
                {isAdmin && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-slate-900">Related Activity Log</h4>
                      <span className="text-xs font-semibold text-slate-500">
                        Read-only monitoring (stock edits disabled)
                      </span>
                    </div>
                    {pData.relatedAuditLogs && pData.relatedAuditLogs.length > 0 ? (
                      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50">
                        {pData.relatedAuditLogs.slice(0, 5).map((log) => (
                          <div key={log.id} className="px-3 py-2 text-xs">
                            <span className="font-bold text-slate-900">{log.action}</span> — {log.details}
                            <span className="block text-slate-500">
                              {log.date} · {log.user_name}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No matching audit log entries yet.</p>
                    )}
                  </div>
                )}

                {/* ROLE 3: Distributor Detailed Batch & Expiry Inventory + GRN / Billing */}
                {isDistributor && pData.batches && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">
                        Batch & Expiry Breakdown (FEFO Order)
                      </h4>
                      {can('stock:manage') && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setShowAddBatch((v) => !v)}
                        >
                          <Plus className="w-4 h-4" />
                          {showAddBatch ? 'Cancel Add Batch' : 'Add Received Batch'}
                        </Button>
                      )}
                    </div>

                    {showAddBatch && can('stock:manage') && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          addStockBatch(prod.id, batchNoInput, batchExpiryInput, Number(batchQtyInput));
                          setBatchNoInput('');
                          setBatchQtyInput(20);
                          setShowAddBatch(false);
                        }}
                        className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
                      >
                        <Field label="Product">
                          <input
                            type="text"
                            readOnly
                            value={`${prod.name} (${prod.sku})`}
                            className={`${inputCls} bg-slate-100 text-slate-700`}
                          />
                        </Field>
                        <Field label="Batch Number">
                          <input
                            value={batchNoInput}
                            onChange={(e) => setBatchNoInput(e.target.value)}
                            placeholder="e.g. B26-099"
                            className={inputCls}
                          />
                        </Field>
                        <Field label="Expiry Date">
                          <input
                            type="date"
                            required
                            value={batchExpiryInput}
                            onChange={(e) => setBatchExpiryInput(e.target.value)}
                            className={inputCls}
                          />
                        </Field>
                        <Field label="Quantity">
                          <input
                            type="number"
                            min={1}
                            required
                            value={batchQtyInput}
                            onChange={(e) => setBatchQtyInput(Number(e.target.value))}
                            className={inputCls}
                          />
                        </Field>
                        <Button type="submit" variant="success">
                          Confirm Add Stock
                        </Button>
                      </form>
                    )}

                    {pData.batches.length === 0 ? (
                      <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
                        No batches currently in your warehouse for {prod.name}.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[540px]">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                            <tr>
                              <th className="py-2 px-3">Batch No</th>
                              <th className="py-2 px-3">Expiry</th>
                              <th className="py-2 px-3 text-right">Available</th>
                              <th className="py-2 px-3">Status</th>
                              {can('stock:manage') && <th className="py-2 px-3 text-right">Adjust</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {pData.batches.map((b) => {
                              const daysLeft = daysBetween(todayISO(), b.expiry);
                              const nearExp = b.qty > 0 && daysLeft <= 90;
                              const isHighlighted = pData.matchedBatch?.id === b.id;
                              return (
                                <tr
                                  key={b.id}
                                  className={`border-b border-slate-100 last:border-0 ${
                                    isHighlighted ? 'bg-emerald-50/70' : ''
                                  }`}
                                >
                                  <td className="py-2 px-3 font-mono font-bold text-slate-900">
                                    {b.batch_no}
                                  </td>
                                  <td className="py-2 px-3 text-slate-700">{b.expiry}</td>
                                  <td className="py-2 px-3 text-right font-bold tabular-nums">{b.qty}</td>
                                  <td className="py-2 px-3">
                                    {nearExp ? (
                                      <StatusBadge status="Near Expiry" />
                                    ) : b.qty === 0 ? (
                                      <StatusBadge status="Inactive" />
                                    ) : (
                                      <StatusBadge status="Active" />
                                    )}
                                  </td>
                                  {can('stock:manage') && (
                                    <td className="py-2 px-3 text-right">
                                      <div className="inline-flex items-center gap-1.5">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          onClick={() => adjustBatchQty(b.id, -1, 'Scanner adjustment')}
                                        >
                                          <Minus className="w-3.5 h-3.5" />1
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          onClick={() => adjustBatchQty(b.id, 1, 'Scanner adjustment')}
                                        >
                                          <Plus className="w-3.5 h-3.5" />1
                                        </Button>
                                      </div>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Incoming Primary Orders (GRN Verification) */}
                    {pData.relatedPrimaryOrders &&
                      pData.relatedPrimaryOrders.some(
                        (x) => x.order.status === 'Approved' || x.order.status === 'Dispatched'
                      ) && (
                        <div className="space-y-2 pt-1">
                          <h4 className="text-sm font-bold text-slate-900">
                            Incoming Company Orders Ready to Receive (GRN)
                          </h4>
                          {pData.relatedPrimaryOrders
                            .filter((x) => x.order.status === 'Approved' || x.order.status === 'Dispatched')
                            .map(({ order }) => (
                              <div
                                key={order.id}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-emerald-200 bg-emerald-50"
                              >
                                <div className="text-xs sm:text-sm">
                                  <span className="font-bold text-slate-900">{order.order_no}</span> · Status:{' '}
                                  <strong>{order.status}</strong> · Date: {order.date}
                                </div>
                                <Button
                                  type="button"
                                  variant="success"
                                  onClick={() => receivePrimaryOrderGRN(order.id)}
                                >
                                  <PackageCheck className="w-4 h-4" />
                                  Confirm Stock Receipt (GRN)
                                </Button>
                              </div>
                            ))}
                        </div>
                      )}

                    {/* Pending Retailer Orders containing this Product */}
                    {pData.relatedSecondaryOrders &&
                      pData.relatedSecondaryOrders.some((x) => x.order.status === 'Submitted') && (
                        <div className="space-y-2 pt-1">
                          <h4 className="text-sm font-bold text-slate-900">
                            Pending Shop Orders Needing This Item
                          </h4>
                          {pData.relatedSecondaryOrders
                            .filter((x) => x.order.status === 'Submitted')
                            .map(({ order, retailer }) => {
                              const line = order.items.find((i) => i.product_id === prod.id);
                              const needed = (line?.qty ?? 0) + (line?.free_qty ?? 0);
                              const enough = (pData.totalAvailableQty ?? 0) >= needed;
                              return (
                                <div
                                  key={order.id}
                                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50"
                                >
                                  <div className="text-xs sm:text-sm">
                                    <span className="font-bold text-slate-900">{order.order_no}</span> ·{' '}
                                    {retailer?.name ?? order.from_id} · Needs{' '}
                                    <strong>
                                      {needed} {prod.unit}
                                    </strong>{' '}
                                    <span className={enough ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                                      ({enough ? 'Stock OK' : 'Insufficient Stock'})
                                    </span>
                                  </div>
                                  {can('orders:secondary_manage') && (
                                    <Button
                                      type="button"
                                      variant="success"
                                      disabled={!enough}
                                      onClick={() => billAndDispatchSecondaryOrder(order.id)}
                                    >
                                      <Receipt className="w-4 h-4" />
                                      Make Bill & Send Delivery
                                    </Button>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      )}

                    {/* Schema limitation note for Distributor-to-Distributor Transfer */}
                    <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-600">
                      <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <span>
                        Distributor-to-distributor stock transfer verification is not enabled in the current database schema (single-warehouse batch model only).
                      </span>
                    </div>
                  </div>
                )}

                {/* ROLE 2: Company Manager Primary Orders for this Product */}
                {isManager && pData.relatedPrimaryOrders && pData.relatedPrimaryOrders.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      Distributor Primary Orders Including {prod.name}
                    </h4>
                    <div className="space-y-2">
                      {pData.relatedPrimaryOrders.map(({ order, distributor }) => {
                        const line = order.items.find((i) => i.product_id === prod.id);
                        return (
                          <div
                            key={order.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50"
                          >
                            <div className="text-xs sm:text-sm">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900">{order.order_no}</span>
                                <StatusBadge status={order.status} />
                              </div>
                              <p className="text-slate-600 mt-0.5">
                                {distributor?.name ?? order.from_id} · Qty:{' '}
                                <strong>
                                  {line?.qty ?? 0} {prod.unit}
                                </strong>
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {can('orders:primary_approve') && order.status === 'Submitted' && (
                                <Button
                                  type="button"
                                  variant="success"
                                  onClick={() => updatePrimaryOrderStatus(order.id, 'Approved')}
                                >
                                  Approve Order
                                </Button>
                              )}
                              {can('orders:primary_approve') && order.status === 'Approved' && (
                                <Button
                                  type="button"
                                  onClick={() => updatePrimaryOrderStatus(order.id, 'Dispatched')}
                                >
                                  <Truck className="w-4 h-4" />
                                  Mark Dispatched
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* ROLE 4: Salesman Stock Receipt Status & Retailer Order Visibility */}
                {isSalesman && (
                  <div className="space-y-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:text-sm">
                      <p className="font-bold text-slate-900">Distributor Inventory Check</p>
                      <p className="text-slate-700 mt-0.5">
                        {(pData.totalAvailableQty ?? 0) > 0
                          ? `Stock is received and available at distributor (${pData.totalAvailableQty} ${prod.unit}).`
                          : 'No stock currently in distributor inventory.'}{' '}
                        {pData.relatedPrimaryOrders?.some((x) => x.order.status === 'Dispatched') &&
                          'Incoming company dispatch is in transit (awaiting distributor GRN).'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                      <p className="text-xs sm:text-sm font-bold text-slate-800">Recent Shop Orders</p>
                      {pData.relatedSecondaryOrders && pData.relatedSecondaryOrders.length > 0 ? (
                        pData.relatedSecondaryOrders.slice(0, 5).map(({ order, retailer }) => (
                          <div key={order.id} className="flex items-center justify-between text-xs sm:text-sm">
                            <span>
                              <strong>{order.order_no}</strong> — {retailer?.name ?? order.from_id} ({order.date})
                            </span>
                            <StatusBadge status={order.status} />
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-slate-500">No shop orders placed for this item yet.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* ROLE 4 & 5: Salesman / Retailer Add Scanned Product to Order */}
                {canPlaceRetailerOrder && orderCalc && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const targetRet = isRetailer
                        ? currentUser.linked_entity_id || 'RET-1'
                        : orderRetailerId;
                      if (!targetRet) {
                        notify('Please select a retailer.', 'error');
                        return;
                      }
                      if (
                        createSecondaryOrder(
                          targetRet,
                          [{ product_id: prod.id, qty: Number(orderQty) }],
                          orderNotes || `Ordered via Barcode Scanner (${prod.sku})`
                        )
                      ) {
                        setOrderNotes('');
                        setOrderSuccessMsg('Order placed successfully.');
                      }
                    }}
                    className="rounded-xl border-2 border-emerald-200 bg-emerald-50/60 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-emerald-950">
                        {isRetailer ? 'Add Scanned Product to New Order' : 'Add Scanned Product to Retail Order'}
                      </h4>
                      <span className="text-xs font-semibold text-emerald-800">
                        Requires confirmation
                      </span>
                    </div>

                    {orderSuccessMsg && (
                      <div className="flex items-center gap-2 rounded-lg bg-emerald-100 border border-emerald-300 px-3 py-2 text-xs sm:text-sm font-bold text-emerald-900">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{orderSuccessMsg}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {!isRetailer && (
                        <Field label="Select Retailer">
                          <select
                            required
                            value={orderRetailerId}
                            onChange={(e) => setOrderRetailerId(e.target.value)}
                            className={inputCls}
                          >
                            <option value="">Select Retailer</option>
                            {salesmanRetailers.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} ({r.type})
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      <Field label={`Quantity (${prod.unit})`}>
                        <input
                          type="number"
                          min={1}
                          required
                          value={orderQty}
                          onChange={(e) => setOrderQty(Number(e.target.value))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Order Note (Optional)">
                        <input
                          value={orderNotes}
                          onChange={(e) => setOrderNotes(e.target.value)}
                          placeholder="e.g. Urgent delivery"
                          className={inputCls}
                        />
                      </Field>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-emerald-200 text-xs sm:text-sm">
                      <div className="text-slate-700 space-y-0.5">
                        <span>
                          Est. Total:{' '}
                          <strong className="text-slate-900 tabular-nums">
                            {formatMoney(orderCalc.rate * Number(orderQty || 0) - orderCalc.discount + orderCalc.tax)}
                          </strong>{' '}
                          (incl. GST {prod.tax_rate}%)
                        </span>
                        {orderCalc.schemeName && (
                          <span className="block text-emerald-800 font-semibold">
                            Offer: {orderCalc.schemeName}
                            {orderCalc.freeQty > 0 ? ` (+${orderCalc.freeQty} free)` : ''}
                          </span>
                        )}
                      </div>
                      <Button
                        type="submit"
                        variant="success"
                        disabled={!pData.isAvailableForOrder}
                      >
                        <Plus className="w-4 h-4" />
                        {pData.isAvailableForOrder ? 'Confirm & Place Order' : 'Out of Stock'}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            );
          })()}

          {/* ── PAYLOAD: ORDER (Primary or Secondary) ────────────────────── */}
          {lookupResult.payload?.kind === 'order' && (() => {
            const oData = lookupResult.payload;
            const ord = oData.order;
            const allItemsVerified =
              oData.itemsWithMeta.length > 0 &&
              oData.itemsWithMeta.every((i) => verifiedItemIds[i.itemId]);

            return (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">{ord.order_no}</h3>
                      <StatusBadge status={ord.status} />
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 mt-1">
                      Party: <strong>{oData.partyName}</strong> · Date: {ord.date}
                    </p>
                    {oData.partySubtext && <p className="text-xs text-slate-500">{oData.partySubtext}</p>}
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-slate-500">Order Total (incl. GST)</p>
                    <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                      {formatMoney(ord.total)}
                    </p>
                  </div>
                </div>

                <OrderSteps type={ord.type} status={ord.status} />

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[500px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                      <tr>
                        {currentRole !== 'retailer' && <th className="py-2 px-3">Verify</th>}
                        <th className="py-2 px-3">Product / SKU</th>
                        <th className="py-2 px-3 text-right">Ordered Qty</th>
                        {currentRole !== 'retailer' && <th className="py-2 px-3 text-right">In Stock</th>}
                        <th className="py-2 px-3 text-right">Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {oData.itemsWithMeta.map((item) => (
                        <tr key={item.itemId} className="border-b border-slate-100 last:border-0">
                          {currentRole !== 'retailer' && (
                            <td className="py-2 px-3">
                              <input
                                type="checkbox"
                                checked={Boolean(verifiedItemIds[item.itemId])}
                                onChange={() => toggleVerifyItem(item.itemId)}
                                className="w-4 h-4 accent-emerald-700"
                                aria-label={`Verify ${item.product?.name ?? item.itemId}`}
                              />
                            </td>
                          )}
                          <td className="py-2 px-3">
                            <span className="font-semibold text-slate-900">
                              {item.product?.name ?? item.itemId}
                            </span>
                            <span className="block font-mono text-xs text-slate-500">
                              {item.product?.sku}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums">
                            {item.qty} {item.product?.unit ?? ''}
                            {item.freeQty > 0 && (
                              <span className="block text-xs text-emerald-700">+{item.freeQty} free</span>
                            )}
                          </td>
                          {currentRole !== 'retailer' && (
                            <td className="py-2 px-3 text-right tabular-nums">
                              <span
                                className={
                                  (item.availableStock ?? 0) >= item.qty + item.freeQty
                                    ? 'text-emerald-800 font-semibold'
                                    : 'text-red-700 font-semibold'
                                }
                              >
                                {item.availableStock ?? 0}
                              </span>
                            </td>
                          )}
                          <td className="py-2 px-3 text-right tabular-nums">{formatMoney(item.rate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Linked invoice / delivery info for Retailer */}
                {(oData.linkedInvoice || oData.linkedDispatch) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
                    {oData.linkedInvoice && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs text-slate-500">Linked Invoice</p>
                          <p className="font-bold text-slate-900">{oData.linkedInvoice.invoice_no}</p>
                        </div>
                        <StatusBadge status={oData.linkedInvoice.status} />
                      </div>
                    )}
                    {oData.linkedDispatch && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs text-slate-500">Delivery Status</p>
                          <p className="font-bold text-slate-900">{oData.linkedDispatch.vehicle}</p>
                        </div>
                        <StatusBadge status={oData.linkedDispatch.status} />
                      </div>
                    )}
                  </div>
                )}

                {/* Authorized Order Confirmation Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {currentRole === 'company_manager' &&
                    can('orders:primary_approve') &&
                    ord.type === 'P' &&
                    ord.status === 'Submitted' && (
                      <Button
                        type="button"
                        variant="success"
                        onClick={() => updatePrimaryOrderStatus(ord.id, 'Approved')}
                      >
                        Approve Primary Order
                      </Button>
                    )}

                  {currentRole === 'company_manager' &&
                    can('orders:primary_approve') &&
                    ord.type === 'P' &&
                    ord.status === 'Approved' && (
                      <Button
                        type="button"
                        onClick={() => updatePrimaryOrderStatus(ord.id, 'Dispatched')}
                      >
                        <Truck className="w-4 h-4" />
                        {allItemsVerified ? 'Confirm Dispatch (Verified)' : 'Mark Dispatched'}
                      </Button>
                    )}

                  {currentRole === 'distributor' &&
                    can('orders:primary_create') &&
                    ord.type === 'P' &&
                    (ord.status === 'Approved' || ord.status === 'Dispatched') && (
                      <Button
                        type="button"
                        variant="success"
                        onClick={() => receivePrimaryOrderGRN(ord.id)}
                      >
                        <PackageCheck className="w-4 h-4" />
                        Confirm Stock Receipt (GRN)
                      </Button>
                    )}

                  {currentRole === 'distributor' &&
                    can('orders:secondary_manage') &&
                    ord.type === 'S' &&
                    ord.status === 'Submitted' && (
                      <Button
                        type="button"
                        variant="success"
                        onClick={() => billAndDispatchSecondaryOrder(ord.id)}
                      >
                        <Receipt className="w-4 h-4" />
                        Make Bill & Send Delivery
                      </Button>
                    )}
                </div>
              </div>
            );
          })()}

          {/* ── PAYLOAD: INVOICE (Accountant) ────────────────────────────── */}
          {lookupResult.payload?.kind === 'invoice' && (() => {
            const iData = lookupResult.payload;
            const inv = iData.invoice;
            const halfTax = inv.tax_total / 2;

            return (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">{inv.invoice_no}</h3>
                      <StatusBadge status={inv.status} />
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-800 mt-1">
                      {iData.partyDetails}
                    </p>
                    {iData.distributorName && inv.order_type === 'S' && (
                      <p className="text-xs text-slate-600">Distributor: {iData.distributorName}</p>
                    )}
                    <p className="text-xs text-slate-500 mt-0.5">
                      Bill Date: {inv.date} · Due Date: {inv.due_date}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button type="button" variant="outline" onClick={() => setPrintInvoice(inv)}>
                      <Printer className="w-4 h-4" />
                      Print Bill
                    </Button>
                  </div>
                </div>

                {/* Amounts Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-semibold text-slate-500">Invoice Total</p>
                    <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                      {formatMoney(inv.total)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-xs font-semibold text-emerald-800">Paid Amount</p>
                    <p className="text-lg font-extrabold text-emerald-900 tabular-nums">
                      {formatMoney(inv.paid_amount)}
                    </p>
                  </div>
                  <div
                    className={`rounded-xl border p-3 ${
                      iData.outstandingBalance > 0
                        ? 'border-red-200 bg-red-50'
                        : 'border-emerald-200 bg-emerald-50'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-600">Outstanding Amount</p>
                    <p
                      className={`text-lg font-extrabold tabular-nums ${
                        iData.outstandingBalance > 0 ? 'text-red-700' : 'text-emerald-900'
                      }`}
                    >
                      {formatMoney(iData.outstandingBalance)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-semibold text-slate-500">Tax (CGST+SGST)</p>
                    <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatMoney(halfTax)} + {formatMoney(halfTax)}
                    </p>
                  </div>
                </div>

                {/* Credit Notes */}
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold text-slate-900">Related Credit Notes</h4>
                  {iData.creditNotes.length === 0 ? (
                    <p className="text-xs text-slate-500">No credit notes linked to this invoice or party.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {iData.creditNotes.map((cn) => (
                        <div
                          key={cn.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm"
                        >
                          <div>
                            <strong className="font-mono text-slate-900">{cn.note_no}</strong> — {cn.reason}
                            <span className="block text-xs text-slate-500">Date: {cn.date}</span>
                          </div>
                          <span className="font-bold text-emerald-800 tabular-nums">
                            {formatMoney(cn.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Financial Transaction History */}
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold text-slate-900">Payment History</h4>
                  {iData.payments.length === 0 ? (
                    <p className="text-xs text-slate-500">No payments recorded for this invoice yet.</p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                          <tr>
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Mode</th>
                            <th className="py-2 px-3">Reference</th>
                            <th className="py-2 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {iData.payments.map((p) => (
                            <tr key={p.id} className="border-b border-slate-100 last:border-0">
                              <td className="py-2 px-3">{p.date}</td>
                              <td className="py-2 px-3 font-semibold">{p.mode}</td>
                              <td className="py-2 px-3 font-mono text-xs text-slate-600">{p.ref_no}</td>
                              <td className="py-2 px-3 text-right font-bold text-emerald-800 tabular-nums">
                                {formatMoney(p.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {paymentSuccessMsg && (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-100 border border-emerald-300 px-3 py-2 text-xs sm:text-sm font-bold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{paymentSuccessMsg}</span>
                  </div>
                )}

                {/* Explicit Payment Confirmation Form (Never auto-marked on scan!) */}
                {can('payments:record') && iData.outstandingBalance > 0 && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!payMode) {
                        notify('Please select a payment mode.', 'error');
                        return;
                      }
                      if (recordPayment(inv.id, Number(payAmount), payMode, payRef)) {
                        setPayRef('');
                        setPayMode('');
                        setPaymentSuccessMsg('Payment recorded.');
                      }
                    }}
                    className="rounded-xl border-2 border-emerald-200 bg-emerald-50/60 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-emerald-950">Record Payment</h4>
                      <span className="text-xs font-semibold text-emerald-800">
                        Requires explicit confirmation
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                      <Field label="Payment Amount (₹)">
                        <input
                          type="number"
                          required
                          min={1}
                          max={iData.outstandingBalance}
                          value={payAmount}
                          onChange={(e) => setPayAmount(Number(e.target.value))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Mode">
                        <select
                          required
                          value={payMode}
                          onChange={(e) => setPayMode(e.target.value as PaymentMode | '')}
                          className={inputCls}
                        >
                          <option value="">Select Payment Mode</option>
                          <option value="UPI">UPI</option>
                          <option value="Cash">Cash</option>
                          <option value="Bank Transfer">Bank Transfer</option>
                          <option value="Cheque">Cheque</option>
                        </select>
                      </Field>
                      <Field label="Reference Number">
                        <input
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                          placeholder="e.g. UPI-9921"
                          className={inputCls}
                        />
                      </Field>
                      <Button type="submit" variant="success">
                        Confirm Payment
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            );
          })()}

          {/* ── PAYLOAD: CREDIT NOTE (Accountant) ────────────────────────── */}
          {lookupResult.payload?.kind === 'credit_note' && (() => {
            const cn = lookupResult.payload.creditNote;
            const linkedInv = lookupResult.payload.linkedInvoice;
            return (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">{cn.note_no}</h3>
                    <p className="text-xs sm:text-sm font-semibold text-slate-800">{cn.party_name}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{cn.reason}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-slate-500">Credit Note Amount</p>
                    <p className="text-xl font-extrabold text-emerald-800 tabular-nums">
                      {formatMoney(cn.amount)}
                    </p>
                    <p className="text-xs text-slate-500">Date: {cn.date}</p>
                  </div>
                </div>
                {linkedInv && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between text-xs sm:text-sm">
                    <span>
                      Linked Invoice: <strong>{linkedInv.invoice_no}</strong> (Total: {formatMoney(linkedInv.total)})
                    </span>
                    <StatusBadge status={linkedInv.status} />
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── PAYLOAD: DISPATCH / DELIVERY (Delivery Staff) ────────────── */}
          {lookupResult.payload?.kind === 'dispatch' && (() => {
            const dData = lookupResult.payload;
            const disp = dData.dispatch;

            return (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">{disp.retailer_name}</h3>
                      <StatusBadge status={disp.status} />
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 mt-1">
                      Order: <strong className="font-mono">{dData.order?.order_no ?? disp.order_id}</strong> ·
                      Dispatch: <strong className="font-mono">{disp.id}</strong> · Bill:{' '}
                      <strong className="font-mono">{dData.invoice?.invoice_no ?? disp.invoice_id}</strong>
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Address: {disp.address} · Vehicle: {disp.vehicle}
                    </p>
                    {disp.pod_note && (
                      <p className="text-xs font-semibold text-emerald-800 mt-1">
                        POD / Note: {disp.pod_note} {disp.delivered_at ? `(${disp.delivered_at})` : ''}
                      </p>
                    )}
                  </div>
                </div>

                {/* Expected Package Items Verification */}
                <div className="space-y-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    Expected Products & Quantities (Verify Package)
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="py-2 px-3">Check</th>
                          <th className="py-2 px-3">Product</th>
                          <th className="py-2 px-3 text-right">Expected Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dData.itemsWithMeta.map((item) => (
                          <tr key={item.itemId} className="border-b border-slate-100 last:border-0">
                            <td className="py-2 px-3">
                              <input
                                type="checkbox"
                                checked={Boolean(verifiedItemIds[item.itemId])}
                                onChange={() => toggleVerifyItem(item.itemId)}
                                className="w-4 h-4 accent-emerald-700"
                                aria-label={`Verify package item ${item.product?.name ?? item.itemId}`}
                              />
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-900">
                              {item.product?.name ?? item.itemId}
                              <span className="block font-mono text-xs text-slate-500">
                                {item.product?.sku}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-bold tabular-nums">
                              {item.qty} {item.product?.unit ?? ''}
                              {item.freeQty > 0 && (
                                <span className="block text-xs text-emerald-700">+{item.freeQty} free</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Delivery Actions (only when not already delivered) */}
                {can('dispatches:update') && disp.status !== 'Delivered' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="success"
                        onClick={() => {
                          setPodMode('deliver');
                          setPodNote('');
                        }}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Confirm Delivery (POD)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setPodMode('fail');
                          setPodNote('');
                        }}
                      >
                        <XCircle className="w-4 h-4" />
                        Record Failed Delivery
                      </Button>
                    </div>

                    {podMode !== 'none' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (podMode === 'deliver') markDispatchDelivered(disp.id, podNote);
                          else markDispatchFailed(disp.id, podNote);
                          setPodMode('none');
                          setPodNote('');
                        }}
                        className="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 flex flex-col sm:flex-row gap-2 items-end"
                      >
                        <div className="flex-1 w-full">
                          <Field
                            label={
                              podMode === 'deliver'
                                ? 'Receiver Name / OTP (Proof of Delivery)'
                                : 'Failed Delivery Reason (e.g. Shop Closed)'
                            }
                          >
                            <input
                              required
                              value={podNote}
                              onChange={(e) => setPodNote(e.target.value)}
                              placeholder={
                                podMode === 'deliver'
                                  ? 'e.g. Received by Ramesh, OTP 4821'
                                  : 'e.g. Shop closed, reattempt tomorrow'
                              }
                              className={inputCls}
                            />
                          </Field>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <Button type="button" variant="outline" onClick={() => setPodMode('none')}>
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            variant={podMode === 'deliver' ? 'success' : 'danger'}
                          >
                            {podMode === 'deliver' ? 'Save Delivery POD' : 'Save Failed Attempt'}
                          </Button>
                        </div>
                      </form>
                    )}

                    <p className="text-xs text-slate-500">
                      Current schema supports Ready, Out for Delivery, Delivered, and Failed statuses.
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
        </Card>
      )}

      {/* Recent Scan History (Current Session) */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600" />
            <h2 className="text-sm font-bold text-slate-900">Recent Scan History (This Session)</h2>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setHistory([])}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Clear
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-500">
            No barcodes scanned yet in this session. Scan with camera or enter a code above.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => executeLookup(item.code, 'manual')}
                className="w-full px-3 py-2 bg-white hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-left transition"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ScanBarcode className="w-4 h-4 text-slate-500 shrink-0" />
                  <span className="font-mono text-xs font-bold text-slate-900">{item.code}</span>
                  <span className="text-xs text-slate-600 truncate">{item.reason}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-400">{item.time}</span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                      item.status === 'Barcode Found' || item.status === 'Already Delivered'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-red-50 text-red-800 border-red-200'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
