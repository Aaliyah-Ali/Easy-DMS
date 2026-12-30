import React from 'react';
import { Printer, X } from 'lucide-react';
import { useDms } from '../context/DmsContext';
import { formatMoney } from '../services/api';
import { Button } from './ui';

export const InvoicePrintModal: React.FC = () => {
  const { printInvoice, setPrintInvoice, db, getProduct } = useDms();
  if (!printInvoice) return null;

  const order = db.orders.find((o) => o.id === printInvoice.order_id);
  const halfTax = printInvoice.tax_total / 2;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setPrintInvoice(null);
      }}
    >
      <div className="bg-white rounded-t-3xl sm:rounded-2xl border-t-2 sm:border-2 border-slate-200 w-full sm:max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 shrink-0 no-print">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">Bill Preview</h2>
          <button
            type="button"
            onClick={() => setPrintInvoice(null)}
            className="w-11 h-11 rounded-xl border-2 border-slate-200 hover:bg-slate-100 flex items-center justify-center"
            aria-label="Close bill"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="overflow-y-auto scroll-touch p-4 sm:p-6 pb-8 pb-safe">
        <div id="printable-receipt" className="border-2 border-slate-300 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="border-b-2 border-slate-200 pb-4 flex flex-col sm:flex-row sm:justify-between gap-2">
            <div>
              <p className="text-xl font-extrabold text-slate-900">{db.settings.company_name}</p>
              <p className="text-sm text-slate-600">{db.settings.address}</p>
              <p className="text-sm text-slate-600">GST: {db.settings.gst_no}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-lg font-bold text-slate-900">TAX INVOICE</p>
              <p className="text-base font-semibold text-slate-800">{printInvoice.invoice_no}</p>
              <p className="text-sm text-slate-600">Date: {printInvoice.date}</p>
              <p className="text-sm text-slate-600">Due: {printInvoice.due_date}</p>
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold text-slate-500">Bill To</p>
            <p className="text-lg font-bold text-slate-900">{printInvoice.party_name}</p>
          </div>

          {order && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-base">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-slate-700">
                    <th className="py-2 pr-2">Item</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Rate</th>
                    <th className="py-2 pl-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => {
                    const prod = getProduct(item.product_id);
                    const lineTotal = item.rate * item.qty - item.discount + item.tax;
                    return (
                      <tr key={item.id} className="border-b border-slate-200">
                        <td className="py-2 pr-2">
                          <span className="font-semibold">{prod?.name ?? item.product_id}</span>
                          {item.free_qty > 0 && (
                            <span className="block text-sm text-emerald-700">
                              + {item.free_qty} free
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">{item.qty}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{formatMoney(item.rate)}</td>
                        <td className="py-2 pl-2 text-right font-semibold tabular-nums">
                          {formatMoney(lineTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="border-t-2 border-slate-200 pt-4 space-y-1 text-base">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatMoney(printInvoice.subtotal)}</span>
            </div>
            {printInvoice.discount_total > 0 && (
              <div className="flex justify-between text-emerald-800">
                <span>Offer Discount</span>
                <span className="tabular-nums">- {formatMoney(printInvoice.discount_total)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-700">
              <span>CGST</span>
              <span className="tabular-nums">{formatMoney(halfTax)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>SGST</span>
              <span className="tabular-nums">{formatMoney(halfTax)}</span>
            </div>
            <div className="flex justify-between text-xl font-bold text-slate-900 border-t-2 border-slate-300 pt-2 mt-2">
              <span>Total Bill</span>
              <span className="tabular-nums">{formatMoney(printInvoice.total)}</span>
            </div>
            <div className="flex justify-between text-base text-slate-700">
              <span>Paid</span>
              <span className="tabular-nums">{formatMoney(printInvoice.paid_amount)}</span>
            </div>
            <div className="flex justify-between text-lg font-bold text-red-700">
              <span>Balance Left</span>
              <span className="tabular-nums">
                {formatMoney(Math.max(0, printInvoice.total - printInvoice.paid_amount))}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-3 mt-5 no-print">
          <Button variant="outline" onClick={() => setPrintInvoice(null)} className="flex-1 sm:flex-none">
            Close
          </Button>
          <Button onClick={() => window.print()} className="flex-1 sm:flex-none">
            <Printer className="w-5 h-5" />
            Print / Save PDF
          </Button>
        </div>
        </div>
      </div>
    </div>
  );
};
