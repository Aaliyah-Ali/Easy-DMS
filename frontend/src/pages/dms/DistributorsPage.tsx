import React, { useState } from 'react';
import { Plus, Check, Ban } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { formatMoney } from '../../services/api';
import { Button, Card, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const DistributorsPage: React.FC = () => {
  const { db, can, notify, addTerritory, addDistributor, setDistributorStatus, getDistributorPendingAmount } = useDms();
  const [open, setOpen] = useState(false);
  const [terOpen, setTerOpen] = useState(false);
  const [terName, setTerName] = useState('');
  const [terRegion, setTerRegion] = useState('');
  const [terCity, setTerCity] = useState('');
  const [name, setName] = useState('');
  const [gstNo, setGstNo] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [territoryId, setTerritoryId] = useState('');
  const [creditLimit, setCreditLimit] = useState(150000);

  const handleAddTerritory = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await addTerritory({ name: terName, region: terRegion, city: terCity });
    if (ok) {
      setTerName('');
      setTerRegion('');
      setTerCity('');
      setTerOpen(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!territoryId) {
      notify('Please select a territory.', 'error');
      return;
    }
    addDistributor({
      code: `DIS-00${db.distributors.length + 1}`,
      name,
      gst_no: gstNo || 'Pending',
      territory_id: territoryId,
      address,
      contact_person: contactPerson,
      phone,
      credit_limit: Number(creditLimit) || 100000,
    });
    setName('');
    setGstNo('');
    setContactPerson('');
    setPhone('');
    setAddress('');
    setTerritoryId('');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Distributors"
        subtitle="See all distributors, their area, credit limit and approval status."
        action={
          can('distributors:approve') && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setTerOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Territory
              </Button>
              <Button onClick={() => setOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Distributor
              </Button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3">
        {db.distributors.map((d) => {
          const ter = db.territories.find((t) => t.id === d.territory_id);
          const pending = getDistributorPendingAmount(d.id);
          return (
            <Card key={d.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">{d.name}</h2>
                  <StatusBadge status={d.status} />
                </div>
                <p className="text-sm text-slate-700">
                  <strong>{d.code}</strong> · {ter?.name ?? 'Area'} · Contact: {d.contact_person} ({d.phone})
                </p>
                <p className="text-xs sm:text-sm text-slate-600">{d.address} · GST: {d.gst_no}</p>
                <p className="text-sm text-slate-800 pt-0.5">
                  Credit Limit: <strong>{formatMoney(d.credit_limit)}</strong> · Pending Bill:{' '}
                  <strong className={pending > d.credit_limit ? 'text-red-700' : 'text-slate-900'}>
                    {formatMoney(pending)}
                  </strong>
                </p>
              </div>

              {can('distributors:approve') && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  {d.status !== 'Active' && (
                    <Button variant="success" onClick={() => setDistributorStatus(d.id, 'Active')}>
                      <Check className="w-4 h-4" />
                      Approve
                    </Button>
                  )}
                  {d.status === 'Active' && (
                    <Button variant="danger" onClick={() => setDistributorStatus(d.id, 'Blocked')}>
                      <Ban className="w-4 h-4" />
                      Block
                    </Button>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <Modal open={open} title="Add New Distributor" onClose={() => setOpen(false)}>
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Business Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Owner / Contact Name">
              <input required value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Contact Person Phone">
              <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="e.g. 9820000003" />
            </Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Area / Territory">
              <select
                required
                value={territoryId}
                onChange={(e) => setTerritoryId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Territory</option>
                {db.territories.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.city ? `${t.city}, ` : ''}{t.region})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Credit Limit (₹)">
              <input type="number" min={0} value={creditLimit} onChange={(e) => setCreditLimit(Number(e.target.value))} className={inputCls} />
            </Field>
          </div>
          <Field label="GST Number (optional)">
            <input value={gstNo} onChange={(e) => setGstNo(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Address">
            <input required value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Distributor
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={terOpen} title="Add Territory (Region & City)" onClose={() => setTerOpen(false)}>
        <form onSubmit={handleAddTerritory} className="space-y-4">
          <Field label="Territory Name">
            <input required value={terName} onChange={(e) => setTerName(e.target.value)} className={inputCls} placeholder="e.g. Pune West" />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Region / State">
              <input required value={terRegion} onChange={(e) => setTerRegion(e.target.value)} className={inputCls} placeholder="e.g. Maharashtra" />
            </Field>
            <Field label="City">
              <input required value={terCity} onChange={(e) => setTerCity(e.target.value)} className={inputCls} placeholder="e.g. Pune" />
            </Field>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setTerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Territory
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
