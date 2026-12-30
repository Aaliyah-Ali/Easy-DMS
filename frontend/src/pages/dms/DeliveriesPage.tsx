import React, { useState } from 'react';
import { CheckCircle2, XCircle, Truck, MapPin } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import type { Dispatch } from '../../types/schema';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const DeliveriesPage: React.FC = () => {
  const { db, can, markDispatchDelivered, markDispatchFailed } = useDms();
  const [active, setActive] = useState<Dispatch | null>(null);
  const [mode, setMode] = useState<'deliver' | 'fail'>('deliver');
  const [note, setNote] = useState('');

  const openAction = (d: Dispatch, m: 'deliver' | 'fail') => {
    setActive(d);
    setMode(m);
    setNote('');
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    if (mode === 'deliver') markDispatchDelivered(active.id, note);
    else markDispatchFailed(active.id, note);
    setActive(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Deliveries"
        subtitle="Drop off items at the shop and tap 'Mark Delivered' with receiver name or OTP."
      />

      {db.dispatches.length === 0 ? (
        <EmptyState message="No deliveries assigned yet." />
      ) : (
        <div className="space-y-3">
          {db.dispatches.map((d) => {
            const inv = db.invoices.find((i) => i.id === d.invoice_id);
            return (
              <Card key={d.id} className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">{d.retailer_name}</h2>
                      <StatusBadge status={d.status} />
                    </div>
                    <p className="text-sm text-slate-700 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
                      {d.address}
                    </p>
                    <p className="text-sm text-slate-700 flex items-center gap-2">
                      <Truck className="w-4 h-4 text-slate-500 shrink-0" />
                      Vehicle: {d.vehicle || 'Assigned Van'} · Bill: {d.invoice_no ?? inv?.invoice_no ?? d.invoice_id}
                    </p>
                    {d.pod_note && (
                      <p className="text-xs font-semibold text-emerald-800 pt-0.5">
                        Proof / Note: {d.pod_note} {d.delivered_at ? `(${d.delivered_at})` : ''}
                      </p>
                    )}
                  </div>
                </div>

                {can('dispatches:update') && d.status !== 'Delivered' && (
                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 pt-1.5">
                    <Button variant="success" className="w-full sm:w-auto" onClick={() => openAction(d, 'deliver')}>
                      <CheckCircle2 className="w-4 h-4" />
                      Mark Delivered
                    </Button>
                    <Button variant="outline" className="w-full sm:w-auto" onClick={() => openAction(d, 'fail')}>
                      <XCircle className="w-4 h-4" />
                      Could Not Deliver
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(active)}
        title={mode === 'deliver' ? 'Confirm Delivery (Proof)' : 'Why could you not deliver?'}
        onClose={() => setActive(null)}
      >
        <form onSubmit={handleConfirm} className="space-y-4">
          <p className="text-base text-slate-700">
            Shop: <strong>{active?.retailer_name}</strong>
          </p>
          <Field
            label={
              mode === 'deliver'
                ? 'Receiver Name or OTP (Proof of Delivery)'
                : 'Reason (e.g. Shop Closed)'
            }
          >
            <input
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={inputCls}
              placeholder={mode === 'deliver' ? 'e.g. Received by Ramesh, OTP 4821' : 'e.g. Shop was closed'}
            />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setActive(null)}>
              Cancel
            </Button>
            <Button type="submit" variant={mode === 'deliver' ? 'success' : 'danger'} size="lg">
              Save
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
