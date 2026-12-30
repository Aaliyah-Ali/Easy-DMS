import React, { useMemo, useState } from 'react';
import { Plus, Receipt, X, Tag, Trash2 } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { formatMoney } from '../../services/api';
import {
  Button,
  Card,
  EmptyState,
  Field,
  inputCls,
  Modal,
  OrderSteps,
  PageHeader,
  StatusBadge,
} from '../../components/ui';

interface OrderDraftRow {
  rowId: string;
  product_id: string;
  qty: number;
}

export const SecondaryOrdersPage: React.FC = () => {
  const {
    db,
    currentUser,
    currentRole,
    can,
    notify,
    getProduct,
    getRetailer,
    getProductStock,
    calcLineWithScheme,
    createSecondaryOrder,
    billAndDispatchSecondaryOrder,
    rejectSecondaryOrder,
  } = useDms();

  const isRetailer = currentRole === 'retailer';
  const myRetailerId = isRetailer ? currentUser?.linked_entity_id || 'RET-1' : '';

  const selectableRetailers = useMemo(() => {
    if (currentRole === 'salesman') {
      const myBeatIds = db.beats
        .filter((b) => b.salesman_id === currentUser?.id)
        .map((b) => b.id);
      const myDistId = currentUser?.linked_entity_id;
      return db.retailers.filter(
        (r) =>
          (!myDistId || r.distributor_id === myDistId) &&
          (myBeatIds.length === 0 || myBeatIds.includes(r.beat_id))
      );
    }
    if (currentRole === 'distributor') {
      const myDistId = currentUser?.linked_entity_id || 'DIST-1';
      return db.retailers.filter((r) => r.distributor_id === myDistId);
    }
    return db.retailers;
  }, [db.beats, db.retailers, currentRole, currentUser]);

  const activeProducts = useMemo(() => db.products.filter((p) => p.status === 'Active'), [db.products]);

  const makeRow = (prodId: string = '', defaultQty = 10): OrderDraftRow => ({
    rowId: `ROW-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    product_id: prodId,
    qty: defaultQty,
  });

  const [open, setOpen] = useState(false);
  const [retailerId, setRetailerId] = useState(isRetailer ? myRetailerId : '');
  const [rows, setRows] = useState<OrderDraftRow[]>(() => [makeRow('', 10)]);
  const [notes, setNotes] = useState('');

  const allOrders = db.orders.filter((o) => o.type === 'S');
  const orders = isRetailer ? allOrders.filter((o) => o.from_id === myRetailerId) : allOrders;

  const lineSummaries = rows.map((row) => {
    const prod = getProduct(row.product_id);
    const qty = Math.max(0, Number(row.qty || 0));
    const stockLeft = prod ? getProductStock(prod.id) : 0;
    const calc = prod
      ? calcLineWithScheme(prod, qty, 'S')
      : { rate: 0, discount: 0, freeQty: 0, tax: 0 };
    const lineBase = calc.rate * qty;
    const lineTotal = lineBase - calc.discount + calc.tax;
    return { row, prod, qty, stockLeft, calc, lineBase, lineTotal };
  });

  const orderSubtotal = lineSummaries.reduce((s, l) => s + l.lineBase, 0);
  const orderDiscountTotal = lineSummaries.reduce((s, l) => s + l.calc.discount, 0);
  const orderTaxTotal = lineSummaries.reduce((s, l) => s + l.calc.tax, 0);
  const orderFinalTotal = orderSubtotal - orderDiscountTotal + orderTaxTotal;

  const addItemRow = () => {
    setRows((prev) => [...prev, makeRow('', 5)]);
  };

  const updateRow = (rowId: string, patch: Partial<OrderDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowId !== rowId) : prev));
  };

  const handlePlaceOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const targetRet = isRetailer ? myRetailerId : retailerId;
    if (!targetRet) {
      notify('Please select a retailer.', 'error');
      return;
    }
    if (rows.some((r) => !r.product_id)) {
      notify('Please select a product for every item row.', 'error');
      return;
    }
    const payload = rows.map((r) => ({ product_id: r.product_id, qty: Number(r.qty) }));
    if (createSecondaryOrder(targetRet, payload, notes)) {
      setNotes('');
      if (!isRetailer) setRetailerId('');
      setRows([makeRow('', 10)]);
      setOpen(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isRetailer ? 'Order Items' : currentRole === 'salesman' ? 'Take Order' : 'Shop Orders'}
        subtitle={
          can('orders:secondary_manage')
            ? 'Tap "Make Bill & Send" to reduce stock, make GST bill and send for delivery.'
            : 'Pick items easily. Offers and GST calculate automatically.'
        }
        action={
          (can('orders:secondary_create') || can('orders:secondary_manage')) && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              Place New Order
            </Button>
          )
        }
      />

      {/* Active Offers Banner */}
      {db.schemes.some((s) => s.status === 'Active') && (
        <Card className="bg-emerald-50 border-emerald-200">
          <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm sm:text-base mb-1">
            <Tag className="w-4 h-4" />
            Active Offers (applied automatically)
          </div>
          <ul className="text-xs sm:text-sm text-emerald-900 space-y-0.5">
            {db.schemes
              .filter((s) => s.status === 'Active')
              .map((s) => (
                <li key={s.id}>• {s.name}</li>
              ))}
          </ul>
        </Card>
      )}

      {orders.length === 0 ? (
        <EmptyState message="No orders yet. Tap 'Place New Order' to start." />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const ret = getRetailer(order.from_id);
            return (
              <Card key={order.id} className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">{order.order_no}</h2>
                      <StatusBadge status={order.status} />
                    </div>
                    <p className="text-sm text-slate-700 mt-0.5">
                      Shop: <strong>{ret?.name ?? order.from_id}</strong> · Date: {order.date}
                    </p>
                    <ul className="mt-1.5 space-y-0.5 text-sm text-slate-800">
                      {order.items.map((item) => {
                        const prod = getProduct(item.product_id);
                        return (
                          <li key={item.id}>
                            • <strong>{prod?.name ?? item.product_id}</strong> — {item.qty} {prod?.unit ?? ''}
                            {item.free_qty > 0 && (
                              <span className="text-emerald-700 font-semibold"> (+{item.free_qty} FREE)</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {order.scheme_applied_name && (
                      <p className="text-xs font-semibold text-emerald-800 mt-1">
                        Offer applied: {order.scheme_applied_name}
                      </p>
                    )}
                    {order.notes && <p className="text-xs text-slate-600 mt-1">Note: {order.notes}</p>}
                  </div>

                  <div className="sm:text-right shrink-0">
                    <p className="text-xs text-slate-600">Total Bill</p>
                    <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                      {formatMoney(order.total)}
                    </p>
                    {order.discount_total > 0 && (
                      <p className="text-xs font-semibold text-emerald-700">
                        Saved {formatMoney(order.discount_total)}
                      </p>
                    )}
                  </div>
                </div>

                <OrderSteps type="S" status={order.status} />

                {can('orders:secondary_manage') && order.status === 'Submitted' && (
                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 pt-1.5">
                    <Button variant="success" className="w-full sm:w-auto" onClick={() => billAndDispatchSecondaryOrder(order.id)}>
                      <Receipt className="w-4 h-4" />
                      Make Bill & Send Delivery
                    </Button>
                    <Button variant="danger" className="w-full sm:w-auto" onClick={() => rejectSecondaryOrder(order.id)}>
                      <X className="w-4 h-4" />
                      Reject
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={open} title="Place Shop Order" onClose={() => setOpen(false)} maxWidthClass="sm:max-w-2xl">
        <form onSubmit={handlePlaceOrder} className="space-y-4">
          {!isRetailer && (
            <Field label="Choose Shop">
              <select
                required
                value={retailerId}
                onChange={(e) => setRetailerId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Retailer</option>
                {selectableRetailers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.type})
                  </option>
                ))}
              </select>
            </Field>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-800">Order Items ({rows.length})</span>
              <Button type="button" variant="outline" onClick={addItemRow}>
                <Plus className="w-4 h-4" />
                Add Item
              </Button>
            </div>

            {lineSummaries.map(({ row, prod, stockLeft, calc, lineTotal }, idx) => (
              <div key={row.rowId} className="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-500">Item #{idx + 1}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeRow(row.rowId)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:text-red-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-8">
                    <Field label="Choose Item">
                      <select
                        required
                        value={row.product_id}
                        onChange={(e) => updateRow(row.rowId, { product_id: e.target.value })}
                        className={inputCls}
                      >
                        <option value="">Select Product</option>
                        {activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {formatMoney(p.ptr)} (In stock: {getProductStock(p.id)})
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="sm:col-span-4">
                    <Field label={`Qty (Avail: ${stockLeft})`}>
                      <input
                        type="number"
                        min={1}
                        required
                        value={row.qty}
                        onChange={(e) => updateRow(row.rowId, { qty: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </Field>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-500">Rate:</span>{' '}
                    <strong className="tabular-nums">{formatMoney(calc.rate)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Offer/Disc:</span>{' '}
                    <strong className="text-emerald-800 tabular-nums">
                      {calc.discount > 0
                        ? `- ${formatMoney(calc.discount)}`
                        : calc.freeQty > 0
                          ? `+${calc.freeQty} free`
                          : formatMoney(0)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">GST ({prod?.tax_rate ?? 0}%):</span>{' '}
                    <strong className="tabular-nums">{formatMoney(calc.tax)}</strong>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-slate-500">Item Total:</span>{' '}
                    <strong className="text-slate-900 tabular-nums">{formatMoney(lineTotal)}</strong>
                  </div>
                </div>
                {calc.schemeName && (
                  <p className="text-xs font-semibold text-emerald-800">
                    Offer applied: {calc.schemeName}
                  </p>
                )}
              </div>
            ))}
          </div>

          <Field label="Note (optional)">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputCls}
              placeholder="e.g. Deliver after 2 PM"
            />
          </Field>

          <div className="bg-slate-100 rounded-xl p-3.5 space-y-1 text-sm sm:text-base">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatMoney(orderSubtotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-800 font-medium">
              <span>Discount Total</span>
              <span className="tabular-nums">- {formatMoney(orderDiscountTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Tax Total (GST)</span>
              <span className="tabular-nums">{formatMoney(orderTaxTotal)}</span>
            </div>
            <div className="flex justify-between font-bold text-base sm:text-lg border-t border-slate-300 pt-2">
              <span>Final Total</span>
              <span className="tabular-nums">{formatMoney(orderFinalTotal)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" size="lg">
              Confirm Order
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
