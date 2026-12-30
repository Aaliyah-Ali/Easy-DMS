import React, { useState } from 'react';
import { Plus, Check, X, Power } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import type { ClaimType } from '../../types/schema';
import { formatMoney, todayISO, addDaysISO } from '../../services/api';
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

export const OffersClaimsPage: React.FC = () => {
  const { db, can, notify, getDistributor, addScheme, toggleSchemeStatus, createClaim, resolveClaim } = useDms();

  const [tab, setTab] = useState<'claims' | 'offers'>('claims');
  const [claimModal, setClaimModal] = useState(false);
  const [offerModal, setOfferModal] = useState(false);

  // Claim form
  const [claimType, setClaimType] = useState<ClaimType | ''>('');
  const [claimAmt, setClaimAmt] = useState(500);
  const [claimReason, setClaimReason] = useState('');
  const [claimProof, setClaimProof] = useState('');

  // Offer form
  const [offerName, setOfferName] = useState('');
  const [offerProdId, setOfferProdId] = useState('');
  const [offerMinQty, setOfferMinQty] = useState(10);
  const [offerPercent, setOfferPercent] = useState(5);
  const [offerStart, setOfferStart] = useState(todayISO());
  const [offerEnd, setOfferEnd] = useState(addDaysISO(todayISO(), 90));

  const submitClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimType) {
      notify('Please select a claim type.', 'error');
      return;
    }
    createClaim(claimType, Number(claimAmt), claimReason, claimProof);
    setClaimType('');
    setClaimReason('');
    setClaimProof('');
    setClaimModal(false);
  };

  const submitOffer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerProdId) {
      notify('Please select a product for this offer.', 'error');
      return;
    }
    if (!offerStart || !offerEnd) {
      notify('Please select both Start Date and End Date.', 'error');
      return;
    }
    if (offerEnd < offerStart) {
      notify('End date cannot be earlier than start date.', 'error');
      return;
    }
    addScheme({
      name: offerName,
      type: 'PERCENT_DISCOUNT',
      start: offerStart,
      end: offerEnd,
      product_ids: [offerProdId],
      rule_json: { min_qty: Number(offerMinQty), discount_percent: Number(offerPercent) },
    });
    setOfferName('');
    setOfferProdId('');
    setOfferStart(todayISO());
    setOfferEnd(addDaysISO(todayISO(), 90));
    setOfferModal(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Offers & Claims"
        subtitle="Simple offers applied on shop orders, and damaged/expired claim approvals."
        action={
          tab === 'claims' && can('claims:create') ? (
            <Button onClick={() => setClaimModal(true)}>
              <Plus className="w-4 h-4" />
              Raise New Claim
            </Button>
          ) : tab === 'offers' && can('schemes:manage') ? (
            <Button onClick={() => setOfferModal(true)}>
              <Plus className="w-4 h-4" />
              Add New Offer
            </Button>
          ) : undefined
        }
      />

      {/* Big Simple Switcher */}
      <div className="grid grid-cols-2 gap-2.5 max-w-sm">
        <button
          type="button"
          onClick={() => setTab('claims')}
          className={`min-h-[40px] rounded-xl font-bold text-sm border-2 transition ${
            tab === 'claims'
              ? 'bg-blue-700 text-white border-blue-700'
              : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
          }`}
        >
          Claims ({db.claims.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('offers')}
          className={`min-h-[40px] rounded-xl font-bold text-sm border-2 transition ${
            tab === 'offers'
              ? 'bg-blue-700 text-white border-blue-700'
              : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
          }`}
        >
          Offers ({db.schemes.length})
        </button>
      </div>

      {tab === 'claims' && (
        <div className="space-y-3">
          {db.claims.length === 0 ? (
            <EmptyState message="No claims raised yet." />
          ) : (
            db.claims.map((c) => {
              const dist = getDistributor(c.distributor_id);
              return (
                <Card key={c.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">{c.type} Claim</h2>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="text-sm font-semibold text-slate-800">{dist?.name ?? c.distributor_id}</p>
                    <p className="text-sm text-slate-700">{c.reason}</p>
                    <p className="text-xs text-slate-500">
                      Date: {c.date} · Proof: {c.proof}
                    </p>
                  </div>

                  <div className="flex flex-col md:items-end gap-2.5 shrink-0">
                    <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                      {formatMoney(c.amount)}
                    </p>
                    {can('claims:approve') && c.status === 'Pending' && (
                      <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
                        <Button variant="success" className="w-full sm:w-auto" onClick={() => resolveClaim(c.id, 'Approved')}>
                          <Check className="w-4 h-4" />
                          Approve (+ Credit Note)
                        </Button>
                        <Button variant="danger" className="w-full sm:w-auto" onClick={() => resolveClaim(c.id, 'Rejected')}>
                          <X className="w-4 h-4" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'offers' && (
        <div className="space-y-3">
          {db.schemes.map((s) => (
            <Card key={s.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">{s.name}</h2>
                  <StatusBadge status={s.status} />
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Valid: {s.start} to {s.end} · Minimum Qty: {s.rule_json.min_qty}
                </p>
              </div>
              {can('schemes:manage') && (
                <Button variant="outline" onClick={() => toggleSchemeStatus(s.id)}>
                  <Power className="w-4 h-4" />
                  {s.status === 'Active' ? 'Turn Off' : 'Turn On'}
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal open={claimModal} title="Raise New Claim" onClose={() => setClaimModal(false)}>
        <form onSubmit={submitClaim} className="space-y-4">
          <Field label="Claim Type">
            <select
              required
              value={claimType}
              onChange={(e) => setClaimType(e.target.value as ClaimType | '')}
              className={inputCls}
            >
              <option value="">Select Claim Type</option>
              <option value="Damaged">Damaged Goods</option>
              <option value="Expired">Expired Stock</option>
              <option value="Scheme">Offer / Scheme</option>
              <option value="Freight">Transport / Freight</option>
            </select>
          </Field>
          <Field label="Claim Amount (₹)">
            <input required type="number" min={1} value={claimAmt} onChange={(e) => setClaimAmt(Number(e.target.value))} className={inputCls} />
          </Field>
          <Field label="Simple Reason">
            <input required value={claimReason} onChange={(e) => setClaimReason(e.target.value)} className={inputCls} placeholder="e.g. 5 boxes broken in delivery" />
          </Field>
          <Field label="Proof Note (Optional)">
            <input value={claimProof} onChange={(e) => setClaimProof(e.target.value)} className={inputCls} placeholder="e.g. Gate pass / challan ref" />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setClaimModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" size="lg">
              Submit Claim
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={offerModal} title="Add Simple Discount Offer" onClose={() => setOfferModal(false)}>
        <form onSubmit={submitOffer} className="space-y-4">
          <Field label="Offer Name">
            <input required value={offerName} onChange={(e) => setOfferName(e.target.value)} className={inputCls} placeholder="e.g. 10% Off on 15+ Boxes" />
          </Field>
          <Field label="Item">
            <select
              required
              value={offerProdId}
              onChange={(e) => setOfferProdId(e.target.value)}
              className={inputCls}
            >
              <option value="">Select Product</option>
              {db.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Minimum Qty">
              <input type="number" min={1} value={offerMinQty} onChange={(e) => setOfferMinQty(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Discount %">
              <input type="number" min={1} max={50} value={offerPercent} onChange={(e) => setOfferPercent(Number(e.target.value))} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Start Date">
              <input
                type="date"
                required
                value={offerStart}
                onChange={(e) => setOfferStart(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="End Date">
              <input
                type="date"
                required
                min={offerStart}
                value={offerEnd}
                onChange={(e) => setOfferEnd(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          {offerEnd < offerStart && (
            <p className="text-xs font-semibold text-red-700">
              End date cannot be earlier than start date.
            </p>
          )}
          <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-sm">
            <span className="font-semibold text-slate-700">Initial Status</span>
            <StatusBadge status="Active" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOfferModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" size="lg">
              Save Offer
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
