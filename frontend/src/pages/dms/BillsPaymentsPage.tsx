import React, { useState } from 'react';
import { Printer, IndianRupee } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import type { Invoice, PaymentMode } from '../../types/schema';
import { formatMoney } from '../../services/api';
import {
  Button,
  Card,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/ui';

export const BillsPaymentsPage: React.FC = () => {
  const { db, currentUser, currentRole, can, notify, setPrintInvoice, recordPayment } = useDms();
  const isRetailer = currentRole === 'retailer';
  const myRetailerId = currentUser?.linked_entity_id || 'RET-1';

  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [amount, setAmount] = useState(0);
  const [mode, setMode] = useState<PaymentMode | ''>('');
  const [refNo, setRefNo] = useState('');

  const invoices = isRetailer
    ? db.invoices.filter((i) => i.order_type === 'S' && i.party_id === myRetailerId)
    : db.invoices;

  const openPay = (inv: Invoice) => {
    setPayInvoice(inv);
    setAmount(Math.max(0, inv.total - inv.paid_amount));
    setMode('');
    setRefNo('');
  };

  const submitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    if (!mode) {
      notify('Please select a payment mode.', 'error');
      return;
    }
    if (recordPayment(payInvoice.id, Number(amount), mode, refNo)) {
      setPayInvoice(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isRetailer ? 'My Bills & Balance' : 'Bills & Money'}
        subtitle="See all bills, print GST invoice, and record Cash, UPI, Bank or Cheque payments."
      />

      {invoices.length === 0 ? (
        <EmptyState message="No bills found yet." />
      ) : (
        <div className="space-y-3">
          {invoices.map((inv) => {
            const left = Math.max(0, inv.total - inv.paid_amount);
            return (
              <Card key={inv.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">{inv.invoice_no}</h2>
                    <StatusBadge status={inv.status} />
                  </div>
                  <p className="text-sm text-slate-800 font-semibold">{inv.party_name}</p>
                  <p className="text-xs text-slate-600">
                    Bill Date: {inv.date} · Due Date: {inv.due_date}
                  </p>
                  <p className="text-sm text-slate-700 pt-0.5">
                    Total: <strong className="tabular-nums">{formatMoney(inv.total)}</strong> · Paid:{' '}
                    <strong className="text-emerald-800 tabular-nums">{formatMoney(inv.paid_amount)}</strong> ·{' '}
                    Balance:{' '}
                    <strong className={left > 0 ? 'text-red-700 tabular-nums' : 'text-emerald-800 tabular-nums'}>
                      {formatMoney(left)}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                  <Button variant="outline" onClick={() => setPrintInvoice(inv)}>
                    <Printer className="w-4 h-4" />
                    Print Bill
                  </Button>
                  {can('payments:record') && left > 0 && (
                    <Button variant="success" onClick={() => openPay(inv)}>
                      <IndianRupee className="w-4 h-4" />
                      Record Payment
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Simple Payment History */}
      {!isRetailer && db.payments.length > 0 && (
        <>
          <div className="md:hidden space-y-2">
            <h2 className="text-base font-bold px-1">Recent Payments Received</h2>
            {db.payments.map((p) => {
              const inv = db.invoices.find((i) => i.id === p.invoice_id);
              return (
                <Card key={p.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">{inv?.invoice_no ?? p.invoice_id}</p>
                    <p className="text-xs text-slate-600">{p.mode} · {p.date}</p>
                    <p className="text-xs text-slate-500 truncate">{p.ref_no}</p>
                  </div>
                  <p className="text-base font-extrabold text-emerald-800 tabular-nums shrink-0">
                    {formatMoney(p.amount)}
                  </p>
                </Card>
              );
            })}
          </div>
          <Card className="hidden md:block overflow-x-auto">
            <h2 className="text-base sm:text-lg font-bold mb-2.5">Recent Payments Received</h2>
            <table className="w-full text-left border-collapse text-sm min-w-[560px]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-700">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 px-3">Bill No.</th>
                  <th className="py-2 px-3">Method</th>
                  <th className="py-2 px-3">Reference</th>
                  <th className="py-2 pl-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {db.payments.map((p) => {
                  const inv = db.invoices.find((i) => i.id === p.invoice_id);
                  return (
                    <tr key={p.id} className="border-b border-slate-200">
                      <td className="py-2 pr-3">{p.date}</td>
                      <td className="py-2 px-3 font-semibold">{inv?.invoice_no ?? p.invoice_id}</td>
                      <td className="py-2 px-3">{p.mode}</td>
                      <td className="py-2 px-3 text-slate-600">{p.ref_no}</td>
                      <td className="py-2 pl-3 text-right font-bold text-emerald-800 tabular-nums">
                        {formatMoney(p.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Modal
        open={Boolean(payInvoice)}
        title={`Record Payment — ${payInvoice?.invoice_no ?? ''}`}
        onClose={() => setPayInvoice(null)}
      >
        <form onSubmit={submitPayment} className="space-y-4">
          <p className="text-base text-slate-700">
            Party: <strong>{payInvoice?.party_name}</strong>
          </p>
          <Field label="Amount Received (₹)">
            <input
              type="number"
              required
              min={1}
              max={payInvoice ? payInvoice.total - payInvoice.paid_amount : undefined}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className={inputCls}
            />
          </Field>
          <Field label="Payment Method">
            <select
              required
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode | '')}
              className={inputCls}
            >
              <option value="">Select Payment Mode</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
            </select>
          </Field>
          <Field label="Ref / Receipt Note (optional)">
            <input value={refNo} onChange={(e) => setRefNo(e.target.value)} className={inputCls} placeholder="e.g. UPI-1234 or Cash" />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayInvoice(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" size="lg">
              Save Payment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const CreditNotesPage: React.FC = () => {
  const { db } = useDms();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Credit Notes"
        subtitle="Money adjusted when a claim is approved or discount is given."
      />
      {db.credit_notes.length === 0 ? (
        <EmptyState message="No credit notes yet." />
      ) : (
        <div className="space-y-3">
          {db.credit_notes.map((cn) => (
            <Card key={cn.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">{cn.note_no}</h2>
                <p className="text-sm font-semibold text-slate-800">{cn.party_name}</p>
                <p className="text-sm text-slate-600">{cn.reason}</p>
                <p className="text-xs text-slate-500 mt-0.5">Date: {cn.date}</p>
              </div>
              <p className="text-xl font-extrabold text-emerald-800 tabular-nums">
                {formatMoney(cn.amount)}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
