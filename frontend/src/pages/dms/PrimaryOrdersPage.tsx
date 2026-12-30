import React, { useMemo, useState } from 'react';
import { Plus, Check, Truck, PackageCheck, X, Trash2 } from 'lucide-react';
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

export const PrimaryOrdersPage: React.FC = () => {
  const {
    db,
    currentUser,
    can,
    notify,
    getProduct,
    getDistributor,
    getDistributorPendingAmount,
    calcLineWithScheme,
    createPrimaryOrder,
    updatePrimaryOrderStatus,
    receivePrimaryOrderGRN,
  } = useDms();

  const activeProducts = useMemo(() => db.products.filter((p) => p.status === 'Active'), [db.products]);

  const makeRow = (prodId: string = '', defaultQty = 20): OrderDraftRow => ({
    rowId: `ROW-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    product_id: prodId,
    qty: defaultQty,
  });

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<OrderDraftRow[]>(() => [makeRow('', 20)]);
  const [notes, setNotes] = useState('');

  const orders = db.orders.filter((o) => o.type === 'P');

  const lineSummaries = rows.map((row) => {
    const prod = getProduct(row.product_id);
    const qty = Math.max(0, Number(row.qty || 0));
    const calc = prod ? calcLineWithScheme(prod, qty, 'P') : { rate: 0, discount: 0, freeQty: 0, tax: 0 };
    const lineBase = calc.rate * qty;
    const lineTotal = lineBase - calc.discount + calc.tax;
    return { row, prod, qty, calc, lineBase, lineTotal };
  });

  const orderSubtotal = lineSummaries.reduce((s, l) => s + l.lineBase, 0);
  const orderDiscountTotal = lineSummaries.reduce((s, l) => s + l.calc.discount, 0);
  const orderTaxTotal = lineSummaries.reduce((s, l) => s + l.calc.tax, 0);
  const orderFinalTotal = orderSubtotal - orderDiscountTotal + orderTaxTotal;

  const myDistId = currentUser?.linked_entity_id || db.distributors[0]?.id || 'DIST-1';
  const dist = getDistributor(myDistId);
  const pending = getDistributorPendingAmount(myDistId);

  const addItemRow = () => {
    setRows((prev) => [...prev, makeRow('', 10)]);
  };

  const updateRow = (rowId: string, patch: Partial<OrderDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowId !== rowId) : prev));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (rows.some((r) => !r.product_id)) {
      notify('Please select a product for every item row.', 'error');
      return;
    }
    const payload = rows.map((r) => ({ product_id: r.product_id, qty: Number(r.qty) }));
    if (createPrimaryOrder(payload, notes)) {
      setNotes('');
      setRows([makeRow('', 20)]);
      setOpen(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={can('orders:primary_create') ? 'Buy from Company' : 'Company Orders'}
        subtitle={
          can('orders:primary_create')
            ? 'Order new stock from the company. Tap "Mark Received" when boxes arrive.'
            : 'Approve orders sent by distributors and mark when dispatched.'
        }
        action={
          can('orders:primary_create') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              New Order to Company
            </Button>
          )
        }
      />

      {can('orders:primary_create') && dist && (
        <Card className="bg-blue-50 border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-blue-900">Your Credit Limit</p>
            <p className="text-lg sm:text-xl font-bold text-blue-950">{formatMoney(dist.credit_limit)}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs sm:text-sm font-semibold text-blue-900">Pending to Pay</p>
            <p className="text-lg sm:text-xl font-bold text-blue-950">{formatMoney(pending)}</p>
          </div>
        </Card>
      )}

      {orders.length === 0 ? (
        <EmptyState message="No company orders yet." />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const party = getDistributor(order.from_id);
            return (
              <Card key={order.id} className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">{order.order_no}</h2>
                      <StatusBadge status={order.status} />
                    </div>
                    <p className="text-sm text-slate-700 mt-0.5">
                      From: <strong>{party?.name ?? order.from_id}</strong> · Date: {order.date}
                    </p>
                    <ul className="mt-1.5 space-y-0.5 text-sm text-slate-800">
                      {order.items.map((item) => {
                        const prod = getProduct(item.product_id);
                        return (
                          <li key={item.id}>
                            • <strong>{prod?.name ?? item.product_id}</strong> — {item.qty} {prod?.unit ?? 'units'} @ {formatMoney(item.rate)}
                          </li>
                        );
                      })}
                    </ul>
                    {order.notes && <p className="text-xs text-slate-600 mt-1.5">Note: {order.notes}</p>}
                  </div>

                  <div className="sm:text-right shrink-0">
                    <p className="text-xs text-slate-600">Total (incl. GST)</p>
                    <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                      {formatMoney(order.total)}
                    </p>
                  </div>
                </div>

                <OrderSteps type="P" status={order.status} />

                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 pt-1.5">
                  {can('orders:primary_approve') && order.status === 'Submitted' && (
                    <>
                      <Button variant="success" className="w-full sm:w-auto" onClick={() => updatePrimaryOrderStatus(order.id, 'Approved')}>
                        <Check className="w-4 h-4" />
                        Approve Order
                      </Button>
                      <Button variant="danger" className="w-full sm:w-auto" onClick={() => updatePrimaryOrderStatus(order.id, 'Rejected')}>
                        <X className="w-4 h-4" />
                        Reject
                      </Button>
                    </>
                  )}
                  {can('orders:primary_approve') && order.status === 'Approved' && (
                    <Button className="w-full sm:w-auto" onClick={() => updatePrimaryOrderStatus(order.id, 'Dispatched')}>
                      <Truck className="w-4 h-4" />
                      Mark Sent (Dispatch)
                    </Button>
                  )}
                  {can('orders:primary_create') && (order.status === 'Approved' || order.status === 'Dispatched') && (
                    <Button variant="success" className="w-full sm:w-auto" onClick={() => receivePrimaryOrderGRN(order.id)}>
                      <PackageCheck className="w-4 h-4" />
                      Mark Received (Add to My Stock)
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={open} title="Order Stock from Company" onClose={() => setOpen(false)} maxWidthClass="sm:max-w-2xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-800">Order Items ({rows.length})</span>
              <Button type="button" variant="outline" onClick={addItemRow}>
                <Plus className="w-4 h-4" />
                Add Item
              </Button>
            </div>

            {lineSummaries.map(({ row, prod, calc, lineTotal }, idx) => (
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
                            {p.name} — {formatMoney(p.pts)} / {p.unit}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="sm:col-span-4">
                    <Field label={`Qty (${prod?.unit ?? 'units'})`}>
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
                    <span className="text-slate-500">Discount:</span>{' '}
                    <strong className="tabular-nums">{formatMoney(calc.discount)}</strong>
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
              </div>
            ))}
          </div>

          <Field label="Note (optional)">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputCls}
              placeholder="e.g. Send urgently"
            />
          </Field>

          <div className="bg-slate-100 rounded-xl p-3.5 space-y-1 text-sm sm:text-base">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatMoney(orderSubtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Discount Total</span>
              <span className="tabular-nums">{formatMoney(orderDiscountTotal)}</span>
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
              Send Order
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
