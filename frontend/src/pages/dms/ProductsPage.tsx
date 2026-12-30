import React, { useState } from 'react';
import { Plus, Power } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { formatMoney } from '../../services/api';
import { Button, Card, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const ProductsPage: React.FC = () => {
  const { db, can, notify, addCategory, addProduct, toggleProductStatus } = useDms();
  const [open, setOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [hsn, setHsn] = useState('300490');
  const [unit, setUnit] = useState('Box');
  const [packSize, setPackSize] = useState('10 packs');
  const [categoryId, setCategoryId] = useState('');
  const [mrp, setMrp] = useState(100);
  const [pts, setPts] = useState(70);
  const [ptr, setPtr] = useState(85);
  const [taxRate, setTaxRate] = useState<string>('');

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await addCategory(catName);
    if (ok) {
      setCatName('');
      setCatOpen(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryId) {
      notify('Please select a category.', 'error');
      return;
    }
    if (taxRate === '') {
      notify('Please select a GST % rate.', 'error');
      return;
    }
    addProduct({
      name,
      sku: sku || `SKU-${db.products.length + 101}`,
      hsn,
      unit,
      pack_size: packSize,
      category_id: categoryId,
      mrp: Number(mrp),
      pts: Number(pts),
      ptr: Number(ptr),
      tax_rate: Number(taxRate),
      reorder_level: 15,
    });
    setName('');
    setSku('');
    setCategoryId('');
    setTaxRate('');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Products & Prices"
        subtitle="Simple price list with GST % for company and shop orders."
        action={
          can('products:manage') && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setCatOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Category
              </Button>
              <Button onClick={() => setOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Product
              </Button>
            </div>
          )
        }
      />

      {/* Mobile Card List */}
      <div className="md:hidden space-y-2.5">
        {db.products.map((p) => {
          const cat = db.categories.find((c) => c.id === p.category_id);
          return (
            <Card key={p.id} className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-base font-bold text-slate-900 leading-snug">{p.name}</p>
                  <p className="text-xs text-slate-500">
                    {p.sku} · {cat?.name ?? 'General'} · {p.unit} ({p.pack_size})
                  </p>
                </div>
                <StatusBadge status={p.status} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-xl p-2">
                <div>
                  <p className="text-xs text-slate-500 font-semibold">MRP</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(p.mrp)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 font-semibold">Dist Rate</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(p.pts)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 font-semibold">Shop Rate</p>
                  <p className="text-sm font-bold text-blue-800 tabular-nums">{formatMoney(p.ptr)}</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span>HSN: {p.hsn} · GST: <strong>{p.tax_rate}%</strong></span>
                {can('products:manage') && (
                  <Button variant="outline" onClick={() => toggleProductStatus(p.id)}>
                    <Power className="w-4 h-4" />
                    {p.status === 'Active' ? 'Hide' : 'Show'}
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Desktop Table */}
      <Card className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm min-w-[680px]">
          <thead>
            <tr className="border-b-2 border-slate-300 text-slate-700">
              <th className="py-2 pr-3">Product Name</th>
              <th className="py-2 px-3">Unit / HSN</th>
              <th className="py-2 px-3 text-right">MRP</th>
              <th className="py-2 px-3 text-right">Distributor Rate</th>
              <th className="py-2 px-3 text-right">Shop Rate</th>
              <th className="py-2 px-3 text-right">GST</th>
              <th className="py-2 px-3">Status</th>
              {can('products:manage') && <th className="py-2 pl-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody>
            {db.products.map((p) => {
              const cat = db.categories.find((c) => c.id === p.category_id);
              return (
                <tr key={p.id} className="border-b border-slate-200">
                  <td className="py-2 pr-3">
                    <div className="font-bold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.sku} · {cat?.name ?? 'General'}
                    </div>
                  </td>
                  <td className="py-2 px-3 text-slate-700">
                    <div>{p.unit} ({p.pack_size})</div>
                    <div className="text-xs text-slate-500">HSN: {p.hsn}</div>
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">{formatMoney(p.mrp)}</td>
                  <td className="py-2 px-3 text-right font-semibold tabular-nums">{formatMoney(p.pts)}</td>
                  <td className="py-2 px-3 text-right font-semibold text-blue-800 tabular-nums">{formatMoney(p.ptr)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{p.tax_rate}%</td>
                  <td className="py-2 px-3">
                    <StatusBadge status={p.status} />
                  </td>
                  {can('products:manage') && (
                    <td className="py-2 pl-3 text-right">
                      <Button variant="outline" onClick={() => toggleProductStatus(p.id)}>
                        <Power className="w-4 h-4" />
                        {p.status === 'Active' ? 'Hide' : 'Show'}
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Modal open={open} title="Add New Product" onClose={() => setOpen(false)}>
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Product Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Soap Pack 4x100g" />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Item Code (SKU)">
              <input value={sku} onChange={(e) => setSku(e.target.value)} className={inputCls} placeholder="MED-109" />
            </Field>
            <Field label="Category">
              <select
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Category</option>
                {db.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Unit">
              <input value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Pack Size">
              <input value={packSize} onChange={(e) => setPackSize(e.target.value)} className={inputCls} />
            </Field>
            <Field label="HSN Code">
              <input value={hsn} onChange={(e) => setHsn(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="MRP (₹)">
              <input type="number" min={1} value={mrp} onChange={(e) => setMrp(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Dist Rate (₹)">
              <input type="number" min={1} value={pts} onChange={(e) => setPts(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Shop Rate (₹)">
              <input type="number" min={1} value={ptr} onChange={(e) => setPtr(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="GST %">
              <select
                required
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className={inputCls}
              >
                <option value="">Select GST %</option>
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Product
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={catOpen} title="Add Product Category" onClose={() => setCatOpen(false)}>
        <form onSubmit={handleAddCategory} className="space-y-4">
          <Field label="Category Name">
            <input required value={catName} onChange={(e) => setCatName(e.target.value)} className={inputCls} placeholder="e.g. Personal Care" />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setCatOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Category
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
