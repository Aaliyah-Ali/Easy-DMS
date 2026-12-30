import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Minus, ArrowRightLeft, ClipboardList, History, RefreshCw, Check, X } from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { addDaysISO, daysBetween, fetchStockBoardApi, todayISO } from '../../services/api';
import type { DistributorInventoryItem } from '../../types/schema';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

export const StockPage: React.FC = () => {
  const {
    db,
    isRemoteApi,
    currentUser,
    currentRole,
    can,
    notify,
    getProduct,
    addStockBatch,
    adjustBatchQty,
    createTransferDemand,
    requestStockTransfer,
    approveStockTransfer,
    completeStockTransfer,
    rejectStockTransfer,
    cancelStockTransfer,
  } = useDms();

  const [subTab, setSubTab] = useState<'batches' | 'transfers' | 'history'>('batches');
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState(addDaysISO(todayISO(), 365));
  const [qty, setQty] = useState(20);

  // Demand & Stock Board state (Workflow 4)
  const [demandOpen, setDemandOpen] = useState(false);
  const [demandProdId, setDemandProdId] = useState('');
  const [demandQty, setDemandQty] = useState(10);
  const [demandPriority, setDemandPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [demandRequiredBy, setDemandRequiredBy] = useState(addDaysISO(todayISO(), 3));

  const [boardProductFilter, setBoardProductFilter] = useState('');
  const [boardItems, setBoardItems] = useState<DistributorInventoryItem[]>([]);
  const [boardLoading, setBoardLoading] = useState(false);

  const [transferModalLot, setTransferModalLot] = useState<DistributorInventoryItem | null>(null);
  const [transferQty, setTransferQty] = useState(5);
  const [transferDemandId, setTransferDemandId] = useState('');
  const [transferRemarks, setTransferRemarks] = useState('');

  const myDistId = currentUser?.role_id === 'distributor' ? currentUser.linked_entity_id : null;
  const demands = db.distributor_demands ?? [];
  const distLots = db.distributor_inventory ?? [];
  const transfers = db.distributor_transfers ?? [];
  const transferLogs = db.distributor_transfer_logs ?? [];

  const loadStockBoard = useCallback(async () => {
    if (!isRemoteApi) {
      setBoardItems([]);
      return;
    }
    setBoardLoading(true);
    try {
      const items = await fetchStockBoardApi(boardProductFilter || undefined);
      setBoardItems(items);
    } catch {
      setBoardItems([]);
    } finally {
      setBoardLoading(false);
    }
  }, [isRemoteApi, boardProductFilter]);

  useEffect(() => {
    if (subTab === 'transfers' && isRemoteApi) {
      void loadStockBoard();
    }
  }, [subTab, isRemoteApi, loadStockBoard]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      notify('Please select a product.', 'error');
      return;
    }
    addStockBatch(productId, batchNo, expiry, Number(qty));
    setProductId('');
    setBatchNo('');
    setQty(20);
    setOpen(false);
  };

  const handleCreateDemand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demandProdId) {
      notify('Please select a product for stock demand.', 'error');
      return;
    }
    const ok = await createTransferDemand(demandProdId, Number(demandQty), demandPriority, demandRequiredBy);
    if (ok) {
      setDemandProdId('');
      setDemandQty(10);
      setDemandOpen(false);
      void loadStockBoard();
    }
  };

  const handleOpenTransferRequest = (lot: DistributorInventoryItem) => {
    setTransferModalLot(lot);
    setTransferQty(Math.min(10, Math.max(1, lot.available_quantity)));
    const matchingDemand = demands.find(
      (d) =>
        d.product_id === lot.product_id &&
        d.remaining_quantity > 0 &&
        (!myDistId || d.distributor_id === myDistId)
    );
    setTransferDemandId(matchingDemand?.id ?? '');
    setTransferRemarks('');
  };

  const handleSubmitTransferRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferModalLot) return;
    const ok = await requestStockTransfer(
      transferModalLot.id,
      Number(transferQty),
      transferDemandId || undefined,
      transferRemarks
    );
    if (ok) {
      setTransferModalLot(null);
      setSubTab('history');
    }
  };

  const sortedBatches = [...db.batches].sort((a, b) => a.expiry.localeCompare(b.expiry));

  return (
    <div className="space-y-4">
      <PageHeader
        title="My Stock (Godown)"
        subtitle="Items expiring soonest appear first, with same-city distributor stock transfers."
        action={
          can('stock:manage') && (
            <div className="flex flex-wrap gap-2">
              {isRemoteApi && (
                <Button variant="outline" onClick={() => setDemandOpen(true)}>
                  <ClipboardList className="w-4 h-4" />
                  Raise Demand
                </Button>
              )}
              <Button onClick={() => setOpen(true)}>
                <Plus className="w-4 h-4" />
                Add Stock
              </Button>
            </div>
          )
        }
      />

      {isRemoteApi && (
        <div className="flex flex-wrap gap-2 bg-white border-2 border-slate-200 rounded-xl p-1.5 w-fit">
          <button
            type="button"
            onClick={() => setSubTab('batches')}
            className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition ${
              subTab === 'batches' ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Warehouse Batches ({sortedBatches.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('transfers')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition ${
              subTab === 'transfers' ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Demands &amp; Stock Board ({demands.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition ${
              subTab === 'history' ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Transfer Requests ({transfers.length})
          </button>
        </div>
      )}

      {subTab === 'batches' && (
        <>
          {/* Simple Stock Summary per Product */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {db.products.map((p) => {
              const total = db.batches.filter((b) => b.product_id === p.id).reduce((s, b) => s + b.qty, 0);
              const low = total <= p.reorder_level;
              return (
                <Card key={p.id} className={low ? 'border-orange-400 bg-orange-50' : ''}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-600">
                        {p.unit} · Min {p.reorder_level}
                      </p>
                    </div>
                    {low && <StatusBadge status="Low Stock" />}
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 mt-2 tabular-nums">
                    {total} <span className="text-sm font-medium text-slate-600">{p.unit}</span>
                  </p>
                </Card>
              );
            })}
          </div>

          {/* Batch List — Mobile Cards */}
          <div className="md:hidden space-y-2.5">
            <h2 className="text-base font-bold px-1">Stock by Batch & Expiry</h2>
            {sortedBatches.map((b) => {
              const prod = getProduct(b.product_id);
              const daysLeft = daysBetween(todayISO(), b.expiry);
              const nearExpiry = b.qty > 0 && daysLeft <= 90;
              return (
                <Card key={b.id} className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-slate-900 leading-snug">{prod?.name ?? b.product_id}</p>
                      <p className="text-xs text-slate-600">
                        Batch: {b.batch_no} · Exp: {b.expiry}
                      </p>
                    </div>
                    {nearExpiry ? (
                      <StatusBadge status="Near Expiry" />
                    ) : b.qty === 0 ? (
                      <StatusBadge status="Inactive" />
                    ) : (
                      <StatusBadge status="Active" />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <p className="text-xs text-slate-500 font-semibold">Qty Left</p>
                      <p className="text-xl font-extrabold text-slate-900 tabular-nums">{b.qty}</p>
                    </div>
                    {can('stock:manage') && (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" aria-label="Remove 1" onClick={() => adjustBatchQty(b.id, -1, 'Damaged/Correction')}>
                          <Minus className="w-4 h-4" />1
                        </Button>
                        <Button variant="outline" aria-label="Add 1" onClick={() => adjustBatchQty(b.id, 1, 'Found/Correction')}>
                          <Plus className="w-4 h-4" />1
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Batch List — Desktop Table */}
          <Card className="hidden md:block overflow-x-auto">
            <h2 className="text-base sm:text-lg font-bold mb-3">Stock by Batch & Expiry</h2>
            <table className="w-full text-left border-collapse text-sm min-w-[640px]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-700">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 px-3">Batch No.</th>
                  <th className="py-2 px-3">Expiry Date</th>
                  <th className="py-2 px-3 text-right">Qty Left</th>
                  <th className="py-2 px-3">Alert</th>
                  {can('stock:manage') && <th className="py-2 pl-3 text-right">Quick Adjust</th>}
                </tr>
              </thead>
              <tbody>
                {sortedBatches.map((b) => {
                  const prod = getProduct(b.product_id);
                  const daysLeft = daysBetween(todayISO(), b.expiry);
                  const nearExpiry = b.qty > 0 && daysLeft <= 90;
                  return (
                    <tr key={b.id} className="border-b border-slate-200">
                      <td className="py-2 pr-3 font-semibold text-slate-900">{prod?.name ?? b.product_id}</td>
                      <td className="py-2 px-3 text-slate-700">{b.batch_no}</td>
                      <td className="py-2 px-3 text-slate-700">{b.expiry}</td>
                      <td className="py-2 px-3 text-right font-bold text-base tabular-nums">{b.qty}</td>
                      <td className="py-2 px-3">
                        {nearExpiry ? (
                          <StatusBadge status="Near Expiry" />
                        ) : b.qty === 0 ? (
                          <StatusBadge status="Inactive" />
                        ) : (
                          <StatusBadge status="Active" />
                        )}
                      </td>
                      {can('stock:manage') && (
                        <td className="py-2 pl-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button variant="outline" onClick={() => adjustBatchQty(b.id, -1, 'Damaged/Correction')}>
                              <Minus className="w-4 h-4" />1
                            </Button>
                            <Button variant="outline" onClick={() => adjustBatchQty(b.id, 1, 'Found/Correction')}>
                              <Plus className="w-4 h-4" />1
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {subTab === 'transfers' && isRemoteApi && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Same-City Distributor Stock Board
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  Eligible surplus lots from distributors in the same company, region, and city.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={boardProductFilter}
                  onChange={(e) => setBoardProductFilter(e.target.value)}
                  className={`${inputCls} !w-auto min-w-[180px]`}
                >
                  <option value="">All Products</option>
                  {db.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <Button variant="outline" onClick={() => void loadStockBoard()} disabled={boardLoading}>
                  <RefreshCw className={`w-4 h-4 ${boardLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
              </div>
            </div>

            {boardItems.length === 0 ? (
              <EmptyState message="No surplus stock available from other distributors in the same city." />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {boardItems.map((lot) => (
                  <div
                    key={lot.id}
                    className="border-2 border-slate-200 rounded-xl p-3 bg-slate-50/70 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm sm:text-base font-bold text-slate-900">
                          {lot.product_name} <span className="text-xs text-slate-500">({lot.product_sku})</span>
                        </p>
                        <StatusBadge status={lot.stock_status === 'AVAILABLE' ? 'Active' : 'Low Stock'} />
                      </div>
                      <p className="text-xs text-slate-700 font-semibold">
                        From: {lot.distributor_name} ({lot.distributor_code}) · {lot.city}, {lot.region}
                      </p>
                      <p className="text-xs text-slate-600">
                        Dist Batch: <span className="font-mono">{lot.distributor_batch_no}</span> · Orig Batch:{' '}
                        <span className="font-mono">{lot.original_batch_no}</span> · Exp: {lot.expiry_date}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                      <span className="text-sm font-extrabold text-emerald-800 tabular-nums">
                        Available: {lot.available_quantity}
                      </span>
                      {can('stock:manage') && (
                        <Button onClick={() => handleOpenTransferRequest(lot)}>
                          <ArrowRightLeft className="w-4 h-4" />
                          Request Stock
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Distributor Stock Demands</h2>
              {can('stock:manage') && (
                <Button variant="outline" onClick={() => setDemandOpen(true)}>
                  <Plus className="w-4 h-4" />
                  New Demand
                </Button>
              )}
            </div>
            {demands.length === 0 ? (
              <EmptyState message="No distributor stock demands raised yet." />
            ) : (
              <div className="space-y-2">
                {demands.map((d) => (
                  <div
                    key={d.id}
                    className="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {d.distributor_name} ({d.city}, {d.region}) — {d.product_name}
                      </p>
                      <p className="text-xs text-slate-600">
                        Required: <strong>{d.required_quantity}</strong> · Fulfilled:{' '}
                        <strong>{d.fulfilled_quantity}</strong> · Remaining:{' '}
                        <strong className="text-red-700">{d.remaining_quantity}</strong> · Priority: {d.priority}
                      </p>
                    </div>
                    <StatusBadge
                      status={
                        d.demand_status === 'FULFILLED'
                          ? 'Delivered'
                          : d.demand_status === 'CANCELLED'
                            ? 'Rejected'
                            : 'Submitted'
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Distributor Inventory &amp; Batch Lineage</h2>
            {distLots.length === 0 ? (
              <EmptyState message="No distributor inventory lots recorded yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[680px]">
                  <thead>
                    <tr className="border-b-2 border-slate-300 text-slate-700">
                      <th className="py-2 pr-3">Distributor</th>
                      <th className="py-2 px-3">Product</th>
                      <th className="py-2 px-3">Distributor Batch</th>
                      <th className="py-2 px-3">Original / Source Batch</th>
                      <th className="py-2 px-3 text-right">Available</th>
                      <th className="py-2 px-3 text-right">Reserved</th>
                      <th className="py-2 pl-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {distLots.map((lot) => (
                      <tr key={lot.id} className="border-b border-slate-200">
                        <td className="py-2 pr-3 font-semibold">
                          {lot.distributor_name} ({lot.city})
                        </td>
                        <td className="py-2 px-3">{lot.product_name}</td>
                        <td className="py-2 px-3 font-mono">{lot.distributor_batch_no}</td>
                        <td className="py-2 px-3 font-mono text-slate-600">
                          {lot.original_batch_no}
                          {lot.source_distributor_batch_no ? ` <- ${lot.source_distributor_batch_no}` : ''}
                        </td>
                        <td className="py-2 px-3 text-right font-bold tabular-nums">{lot.available_quantity}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-amber-800">{lot.reserved_quantity}</td>
                        <td className="py-2 pl-3">{lot.stock_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {subTab === 'history' && isRemoteApi && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Distributor Transfer Requests</h2>
            {transfers.length === 0 ? (
              <EmptyState message="No distributor-to-distributor stock transfers yet." />
            ) : (
              <div className="space-y-2.5">
                {transfers.map((tr) => {
                  const isSource = !myDistId || tr.from_distributor_id === myDistId;
                  const isDest = !myDistId || tr.to_distributor_id === myDistId;
                  const isManager = currentRole === 'super_admin' || currentRole === 'company_manager';
                  return (
                    <div
                      key={tr.id}
                      className="border-2 border-slate-200 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 text-sm sm:text-base">
                            {tr.product_name} · {tr.transfer_quantity} units
                          </span>
                          <StatusBadge
                            status={
                              tr.transfer_status === 'COMPLETED'
                                ? 'Delivered'
                                : tr.transfer_status === 'APPROVED'
                                  ? 'Approved'
                                  : tr.transfer_status === 'REJECTED' || tr.transfer_status === 'CANCELLED'
                                    ? 'Rejected'
                                    : 'Submitted'
                            }
                          />
                        </div>
                        <p className="text-xs sm:text-sm text-slate-700">
                          From: <strong>{tr.from_distributor_name}</strong> ({tr.source_distributor_batch}) → To:{' '}
                          <strong>{tr.to_distributor_name}</strong>
                          {tr.destination_distributor_batch ? ` (${tr.destination_distributor_batch})` : ''}
                        </p>
                        <p className="text-xs text-slate-500">
                          Requested: {tr.requested_date} · Orig Batch: {tr.original_batch_no}
                          {tr.remarks ? ` · ${tr.remarks}` : ''}
                        </p>
                      </div>

                      {can('stock:manage') && (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          {tr.transfer_status === 'REQUESTED' && (isSource || isManager) && (
                            <Button variant="success" onClick={() => void approveStockTransfer(tr.id)}>
                              <Check className="w-4 h-4" />
                              Approve
                            </Button>
                          )}
                          {tr.transfer_status === 'APPROVED' && (isSource || isDest || isManager) && (
                            <Button variant="success" onClick={() => void completeStockTransfer(tr.id)}>
                              <Check className="w-4 h-4" />
                              Complete Transfer
                            </Button>
                          )}
                          {(tr.transfer_status === 'REQUESTED' || tr.transfer_status === 'APPROVED') &&
                            (isSource || isManager) && (
                              <Button variant="danger" onClick={() => void rejectStockTransfer(tr.id)}>
                                <X className="w-4 h-4" />
                                Reject
                              </Button>
                            )}
                          {(tr.transfer_status === 'REQUESTED' || tr.transfer_status === 'APPROVED') &&
                            isDest &&
                            !isSource && (
                              <Button variant="outline" onClick={() => void cancelStockTransfer(tr.id)}>
                                Cancel
                              </Button>
                            )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="space-y-2.5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Transfer Audit Logs</h2>
            {transferLogs.length === 0 ? (
              <EmptyState message="No transfer log entries yet." />
            ) : (
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {transferLogs.map((log) => (
                  <div key={log.id} className="border-b border-slate-200 pb-1.5 text-xs sm:text-sm">
                    <span className="font-bold text-slate-900">
                      [{log.action}] {log.product_sku} ({log.batch_no}) × {log.quantity}
                    </span>{' '}
                    — {log.from_distributor_code} ({log.previous_source_quantity} → {log.new_source_quantity}) to{' '}
                    {log.to_distributor_code} ({log.previous_destination_quantity} → {log.new_destination_quantity})
                    <span className="block text-xs text-slate-500">
                      {log.action_date} · By {log.action_by_name}
                      {log.remarks ? ` · ${log.remarks}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal open={open} title="Add New Stock Batch" onClose={() => setOpen(false)}>
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Product">
            <select
              required
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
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
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Batch Number">
              <input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} className={inputCls} placeholder="B26-099" />
            </Field>
            <Field label="Expiry Date">
              <input required type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Quantity to Add">
            <input required type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Stock
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={demandOpen} title="Raise Distributor Stock Demand" onClose={() => setDemandOpen(false)}>
        <form onSubmit={handleCreateDemand} className="space-y-4">
          <Field label="Product">
            <select
              required
              value={demandProdId}
              onChange={(e) => setDemandProdId(e.target.value)}
              className={inputCls}
            >
              <option value="">Select Product</option>
              {db.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Required Quantity">
              <input
                required
                type="number"
                min={1}
                value={demandQty}
                onChange={(e) => setDemandQty(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
            <Field label="Priority">
              <select
                value={demandPriority}
                onChange={(e) => setDemandPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                className={inputCls}
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </select>
            </Field>
          </div>
          <Field label="Required By Date">
            <input
              type="date"
              value={demandRequiredBy}
              onChange={(e) => setDemandRequiredBy(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setDemandOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Submit Demand
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(transferModalLot)}
        title="Request Same-City Stock Transfer"
        onClose={() => setTransferModalLot(null)}
      >
        {transferModalLot && (
          <form onSubmit={handleSubmitTransferRequest} className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm space-y-1">
              <p className="font-bold text-slate-900">
                {transferModalLot.product_name} ({transferModalLot.product_sku})
              </p>
              <p className="text-xs text-slate-600">
                Source: {transferModalLot.distributor_name} · Batch {transferModalLot.distributor_batch_no} · Available:{' '}
                <strong>{transferModalLot.available_quantity}</strong>
              </p>
            </div>
            <Field label="Quantity to Request">
              <input
                required
                type="number"
                min={1}
                max={transferModalLot.available_quantity}
                value={transferQty}
                onChange={(e) => setTransferQty(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
            <Field label="Link to Open Demand (Optional)">
              <select
                value={transferDemandId}
                onChange={(e) => setTransferDemandId(e.target.value)}
                className={inputCls}
              >
                <option value="">No linked demand</option>
                {demands
                  .filter((d) => d.product_id === transferModalLot.product_id && d.remaining_quantity > 0)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.distributor_name} — {d.remaining_quantity} remaining ({d.priority})
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Remarks (Optional)">
              <input
                value={transferRemarks}
                onChange={(e) => setTransferRemarks(e.target.value)}
                className={inputCls}
                placeholder="Urgent store fulfillment"
              />
            </Field>
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setTransferModalLot(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="success">
                Send Transfer Request
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
