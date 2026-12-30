import React from 'react';
import { Download, Printer } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { daysBetween, exportCsv, formatMoney, todayISO } from '../../services/api';
import { Button, Card, PageHeader, StatCard, StatusBadge } from '../../components/ui';

export const ReportsPage: React.FC = () => {
  const { db, currentRole } = useDms();

  const primarySales =
    db.orders.filter((o) => o.type === 'P').reduce((s, o) => s + o.total, 0) ||
    db.invoices.filter((i) => i.order_type === 'P').reduce((s, i) => s + i.total, 0);
  const secondarySales =
    db.orders.filter((o) => o.type === 'S').reduce((s, o) => s + o.total, 0) ||
    db.invoices.filter((i) => i.order_type === 'S').reduce((s, i) => s + i.total, 0);
  const totalGst = db.invoices.reduce((s, i) => s + i.tax_total, 0);
  const totalPaid = db.payments.reduce((s, p) => s + p.amount, 0);

  // Simple Ageing (0-30, 31-60, 60+ days) from PDF 3.12
  let age0to30 = 0;
  let age31to60 = 0;
  let age60Plus = 0;
  for (const inv of db.invoices) {
    const left = Math.max(0, inv.total - inv.paid_amount);
    if (left <= 0) continue;
    const days = Math.max(0, daysBetween(inv.date, todayISO()));
    if (days <= 30) age0to30 += left;
    else if (days <= 60) age31to60 += left;
    else age60Plus += left;
  }

  const handleDownload = () => {
    exportCsv(
      `dms-bills-report-${todayISO()}.csv`,
      ['Bill No', 'Date', 'Party', 'Total', 'Paid', 'Pending', 'GST', 'Status'],
      db.invoices.map((i) => [
        i.invoice_no,
        i.date,
        i.party_name,
        i.total,
        i.paid_amount,
        Math.max(0, i.total - i.paid_amount),
        i.tax_total,
        i.status,
      ])
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Simple Reports"
        subtitle="Easy summary of sales, pending money, ageing and GST."
        action={
          <div className="flex flex-wrap gap-2 no-print">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="w-4 h-4" />
              Print
            </Button>
            <Button onClick={handleDownload}>
              <Download className="w-4 h-4" />
              Download CSV
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Company Orders" value={formatMoney(primarySales)} tone="blue" />
        <StatCard label="Shop Orders" value={formatMoney(secondarySales)} tone="green" />
        <StatCard label="Payments Collected" value={formatMoney(totalPaid)} tone="green" />
        <StatCard label="Total GST (Bills)" value={formatMoney(totalGst)} tone="amber" />
      </div>

      <Card>
        <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-3">Pending Money by Age</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-3">
            <p className="text-sm font-semibold text-emerald-900">0 – 30 Days</p>
            <p className="text-xl font-extrabold text-emerald-950 mt-0.5 tabular-nums">{formatMoney(age0to30)}</p>
          </div>
          <div className="rounded-xl border-2 border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-semibold text-amber-900">31 – 60 Days</p>
            <p className="text-xl font-extrabold text-amber-950 mt-0.5 tabular-nums">{formatMoney(age31to60)}</p>
          </div>
          <div className="rounded-xl border-2 border-red-200 bg-red-50 p-3">
            <p className="text-sm font-semibold text-red-900">Over 60 Days</p>
            <p className="text-xl font-extrabold text-red-950 mt-0.5 tabular-nums">{formatMoney(age60Plus)}</p>
          </div>
        </div>
      </Card>

      {/* Mobile Bills Cards */}
      <div className="md:hidden space-y-2.5">
        <h2 className="text-base font-bold text-slate-900 px-1">Bills & GST Summary</h2>
        {db.invoices.map((inv) => (
          <Card key={inv.id} className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-base font-bold text-slate-900">{inv.invoice_no}</p>
                <p className="text-xs text-slate-700 leading-snug">{inv.party_name}</p>
              </div>
              <p className="text-base font-extrabold text-red-700 tabular-nums shrink-0">
                {formatMoney(Math.max(0, inv.total - inv.paid_amount))}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs">
              <div>
                <p className="text-slate-500">Subtotal</p>
                <p className="font-bold tabular-nums">{formatMoney(inv.subtotal)}</p>
              </div>
              <div>
                <p className="text-slate-500">GST</p>
                <p className="font-bold tabular-nums">{formatMoney(inv.tax_total)}</p>
              </div>
              <div>
                <p className="text-slate-500">Total</p>
                <p className="font-bold tabular-nums">{formatMoney(inv.total)}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Desktop Table */}
      <Card className="hidden md:block overflow-x-auto">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-3">Bills & GST Summary</h2>
        <table className="w-full text-left border-collapse text-sm min-w-[580px]">
          <thead>
            <tr className="border-b-2 border-slate-300 text-slate-700">
              <th className="py-2 pr-3">Bill No.</th>
              <th className="py-2 px-3">Party</th>
              <th className="py-2 px-3 text-right">Subtotal</th>
              <th className="py-2 px-3 text-right">GST</th>
              <th className="py-2 px-3 text-right">Total</th>
              <th className="py-2 pl-3 text-right">Pending</th>
            </tr>
          </thead>
          <tbody>
            {db.invoices.map((inv) => (
              <tr key={inv.id} className="border-b border-slate-200">
                <td className="py-2 pr-3 font-semibold">{inv.invoice_no}</td>
                <td className="py-2 px-3">{inv.party_name}</td>
                <td className="py-2 px-3 text-right tabular-nums">{formatMoney(inv.subtotal)}</td>
                <td className="py-2 px-3 text-right tabular-nums">{formatMoney(inv.tax_total)}</td>
                <td className="py-2 px-3 text-right font-semibold tabular-nums">{formatMoney(inv.total)}</td>
                <td className="py-2 pl-3 text-right font-bold text-red-700 tabular-nums">
                  {formatMoney(Math.max(0, inv.total - inv.paid_amount))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Company Manager Stock, Warehouse & Activity Report (Available Quantity & Batches only) */}
      {(currentRole === 'company_manager' || currentRole === 'super_admin') && (
        <div className="space-y-4">
          <Card className="overflow-x-auto">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-3">
              Warehouse Stock & Batch Summary
            </h2>
            <table className="w-full text-left border-collapse text-sm min-w-[680px]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-700">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 px-3">Distributor / Warehouse</th>
                  <th className="py-2 px-3">Territory</th>
                  <th className="py-2 px-3">Available Batches</th>
                  <th className="py-2 px-3 text-right">Reorder Level</th>
                  <th className="py-2 pl-3 text-right">Available Qty</th>
                </tr>
              </thead>
              <tbody>
                {db.products.map((prod) => {
                  const prodBatches = db.batches
                    .filter((b) => b.product_id === prod.id)
                    .sort((a, b) => a.expiry.localeCompare(b.expiry));
                  const avail = prodBatches.reduce((s, b) => s + b.qty, 0);
                  const wh = db.warehouses.find((w) => w.id === prodBatches[0]?.warehouse_id) ?? db.warehouses[0];
                  const dist = wh ? db.distributors.find((d) => d.id === wh.distributor_id) : undefined;
                  const ter = dist ? db.territories.find((t) => t.id === dist.territory_id) : undefined;
                  return (
                    <tr key={prod.id} className="border-b border-slate-200">
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-slate-900">{prod.name}</div>
                        <div className="text-xs font-mono text-slate-500">{prod.sku} · {prod.id}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">
                        <div className="font-medium">{dist?.name ?? '-'}</div>
                        <div className="text-xs text-slate-500">{wh ? `${wh.name} (${wh.location})` : '-'}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">
                        {ter ? `${ter.name} (${ter.region})` : '-'}
                      </td>
                      <td className="py-2 px-3">
                        {prodBatches.length > 0 ? (
                          <div className="space-y-0.5 text-xs font-mono text-slate-700">
                            {prodBatches.map((b) => (
                              <div key={b.id}>
                                {b.batch_no} (Exp: {b.expiry}) — <strong>{b.qty}</strong>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No batches</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {prod.reorder_level} {prod.unit}
                      </td>
                      <td className="py-2 pl-3 text-right tabular-nums">
                        <div className="font-bold text-slate-900">
                          {avail} {prod.unit}
                        </div>
                        {avail <= prod.reorder_level && <StatusBadge status="Low Stock" />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Card>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-2.5">
              Relevant Activity Details
            </h2>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {db.audit_logs.slice(0, 10).map((log) => (
                <div key={log.id} className="border-b border-slate-100 pb-1.5 text-sm">
                  <span className="font-bold text-slate-900">{log.action}</span> — {log.details}
                  <span className="block text-xs text-slate-500">
                    {log.date} · By {log.user_name}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
