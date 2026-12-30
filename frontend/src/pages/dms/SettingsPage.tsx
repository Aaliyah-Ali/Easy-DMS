import React, { useState } from 'react';
import { RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { Button, Card, Field, inputCls, PageHeader } from '../../components/ui';

export const SettingsPage: React.FC = () => {
  const { db, isRemoteApi, can, updateSettings, resetAllDemoData, resetToInitialSetup } = useDms();
  const [form, setForm] = useState(db.settings);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        subtitle="Company details, billing prefixes, and recent activity log."
      />

      {/* Company Settings */}
      <Card>
        <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-3">Company Details (Used on Bills)</h2>
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Company Name">
              <input
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="GST Number">
              <input
                value={form.gst_no}
                onChange={(e) => setForm({ ...form, gst_no: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Address">
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Bill Prefix">
              <input
                value={form.invoice_prefix}
                onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Order Prefix">
              <input
                value={form.order_prefix}
                onChange={(e) => setForm({ ...form, order_prefix: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Default Credit Days">
              <input
                type="number"
                min={0}
                value={form.default_credit_days}
                onChange={(e) => setForm({ ...form, default_credit_days: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
          </div>
          {can('settings:manage') && (
            <Button type="submit" variant="success">
              <Save className="w-4 h-4" />
              Save Settings
            </Button>
          )}
        </form>
      </Card>

      {/* Simple Activity Log */}
      <Card>
        <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-2.5">Recent Activity Log</h2>
        <div className="space-y-1.5 max-h-72 overflow-y-auto">
          {db.audit_logs.slice(0, 15).map((log) => (
            <div key={log.id} className="border-b border-slate-200 pb-1.5 text-sm">
              <span className="font-bold text-slate-900">{log.action}</span> — {log.details}
              <span className="block text-xs text-slate-500">
                {log.date} · By {log.user_name}
              </span>
            </div>
          ))}
        </div>
      </Card>

      {/* Reset Demo & One-Time Setup Testing (Offline Demo Only) */}
      {can('settings:manage') && !isRemoteApi && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Card className="bg-emerald-50 border-emerald-200 flex flex-col justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-emerald-900">Test First-Time Super Admin Setup</h2>
              <p className="text-sm text-emerald-800">
                Clears Super Admin accounts only and opens Create Super Admin Account without deleting orders, stock, or bills.
              </p>
            </div>
            <Button variant="outline" onClick={resetToInitialSetup} className="self-start">
              <ShieldCheck className="w-4 h-4" />
              Reset to Initial Setup
            </Button>
          </Card>

          <Card className="bg-red-50 border-red-200 flex flex-col justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-red-900">Reset Demo Data</h2>
              <p className="text-sm text-red-800">
                Brings back all fresh sample orders, stock and bills.
              </p>
            </div>
            <Button variant="danger" onClick={resetAllDemoData} className="self-start">
              <RotateCcw className="w-4 h-4" />
              Reset Everything
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
};
