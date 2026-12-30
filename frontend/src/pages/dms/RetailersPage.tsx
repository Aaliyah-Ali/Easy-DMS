import React, { useState } from 'react';
import { Plus, MapPin, ClipboardList, Receipt } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { formatMoney } from '../../services/api';
import type { Retailer } from '../../types/schema';
import { Button, Card, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const RetailersPage: React.FC = () => {
  const { db, currentUser, can, notify, addBeat, addRetailer, getRetailerPendingAmount, setActiveTab } = useDms();
  const [open, setOpen] = useState(false);
  const [beatOpen, setBeatOpen] = useState(false);
  const [beatName, setBeatName] = useState('');
  const [beatRoute, setBeatRoute] = useState('');
  const [beatSalesmanId, setBeatSalesmanId] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<Retailer['type'] | ''>('');
  const [address, setAddress] = useState('');
  const [distributorId, setDistributorId] = useState('');
  const [beatId, setBeatId] = useState('');
  const [creditLimit, setCreditLimit] = useState(30000);

  const salesmen = db.users.filter((u) => u.role_id === 'salesman' && u.status === 'Active');
  const resolvedDistId =
    distributorId ||
    (currentUser?.role_id === 'distributor' ? currentUser.linked_entity_id : '') ||
    db.distributors[0]?.id ||
    '';

  const handleAddBeat = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await addBeat({
      name: beatName,
      route: beatRoute,
      salesman_id: beatSalesmanId || currentUser?.id || '',
    });
    if (ok) {
      setBeatName('');
      setBeatRoute('');
      setBeatSalesmanId('');
      setBeatOpen(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!type) {
      notify('Please select a shop type.', 'error');
      return;
    }
    if (!beatId) {
      notify('Please select a beat / route.', 'error');
      return;
    }
    if (!resolvedDistId) {
      notify('Please select or create an active Distributor first.', 'error');
      return;
    }
    addRetailer({
      name,
      gst_no: 'Unregistered',
      type,
      distributor_id: resolvedDistId,
      beat_id: beatId,
      address,
      credit_limit: Number(creditLimit) || 25000,
    });
    setName('');
    setType('');
    setAddress('');
    setDistributorId('');
    setBeatId('');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Shops & Daily Route"
        subtitle="Visit each shop on your route to take orders or collect pending money."
        action={
          can('retailers:manage') && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setBeatOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Beat / Route
              </Button>
              <Button onClick={() => setOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Shop
              </Button>
            </div>
          )
        }
      />

      {db.beats.map((beat) => {
        const shops = db.retailers.filter((r) => r.beat_id === beat.id);
        return (
          <Card key={beat.id} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 border-b-2 border-slate-200 pb-2.5">
              <MapPin className="w-5 h-5 text-blue-700" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">{beat.name}</h2>
              <span className="text-sm text-slate-600">— {beat.route}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {shops.length === 0 ? (
                <p className="text-xs sm:text-sm text-slate-500 col-span-full py-1">
                  No shops assigned to this route yet.
                </p>
              ) : (
                shops.map((shop) => {
                  const pending = getRetailerPendingAmount(shop.id);
                  return (
                    <div key={shop.id} className="border-2 border-slate-200 rounded-xl p-3.5 bg-slate-50 flex flex-col justify-between gap-2.5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-slate-900">{shop.name}</h3>
                          <StatusBadge status={shop.status} />
                        </div>
                        <p className="text-sm text-slate-700 mt-0.5">{shop.type}</p>
                        <p className="text-xs text-slate-600">{shop.address}</p>
                        <p className="text-sm font-semibold mt-1.5">
                          Pending Balance:{' '}
                          <span className={pending > 0 ? 'text-red-700' : 'text-emerald-800'}>
                            {formatMoney(pending)}
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={() => setActiveTab('secondary_orders')}>
                          <ClipboardList className="w-4 h-4" />
                          Take Order
                        </Button>
                        <Button variant="outline" onClick={() => setActiveTab('bills_payments')}>
                          <Receipt className="w-4 h-4" />
                          Collect Money
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        );
      })}

      <Modal open={open} title="Add New Shop" onClose={() => setOpen(false)}>
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Shop Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Shop Type">
              <select
                required
                value={type}
                onChange={(e) => setType(e.target.value as Retailer['type'] | '')}
                className={inputCls}
              >
                <option value="">Select Shop Type</option>
                <option value="Chemist">Chemist</option>
                <option value="Kirana">Kirana</option>
                <option value="Supermarket">Supermarket</option>
                <option value="Clinic">Clinic</option>
                <option value="Pharmacy">Pharmacy</option>
                <option value="General Store">General Store</option>
                <option value="Hospital Store">Hospital Store</option>
                <option value="Wholesale">Wholesale</option>
              </select>
            </Field>
            <Field label="Route / Beat">
              <select
                required
                value={beatId}
                onChange={(e) => setBeatId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Beat / Route</option>
                {db.beats.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.route}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Distributor">
              <select
                required
                value={resolvedDistId}
                onChange={(e) => setDistributorId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Distributor</option>
                {db.distributors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Credit Limit (₹)">
              <input type="number" min={0} value={creditLimit} onChange={(e) => setCreditLimit(Number(e.target.value))} className={inputCls} />
            </Field>
          </div>
          <Field label="Address">
            <input required value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Shop
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={beatOpen} title="Add Delivery Beat / Route" onClose={() => setBeatOpen(false)}>
        <form onSubmit={handleAddBeat} className="space-y-4">
          <Field label="Beat Name">
            <input required value={beatName} onChange={(e) => setBeatName(e.target.value)} className={inputCls} placeholder="e.g. Monday North Market" />
          </Field>
          <Field label="Route Description">
            <input required value={beatRoute} onChange={(e) => setBeatRoute(e.target.value)} className={inputCls} placeholder="e.g. Station Road to City Mall" />
          </Field>
          <Field label="Assigned Salesman">
            <select
              required
              value={beatSalesmanId}
              onChange={(e) => setBeatSalesmanId(e.target.value)}
              className={inputCls}
            >
              <option value="">Select Salesman</option>
              {salesmen.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.email})
                </option>
              ))}
              {salesmen.length === 0 && currentUser && (
                <option value={currentUser.id}>{currentUser.name} (Fallback)</option>
              )}
            </select>
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setBeatOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Route
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
