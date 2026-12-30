import React from 'react';
import {
  ShoppingCart,
  ClipboardList,
  Boxes,
  Receipt,
  Store,
  Truck,
  Tag,
  Users,
  Building2,
  Package,
  BarChart3,
  Settings,
  ScanBarcode,
  ArrowRight,
  AlertTriangle,
  ShieldCheck,
  Briefcase,
  UserRound,
  Calculator,
} from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { ROLE_LIST, ROLES_BY_ID } from '../../config/rbac';
import type { RoleName, TabId } from '../../types/schema';
import { Button, Card, PageHeader, StatCard } from '../../components/ui';
import { daysBetween, formatMoney } from '../../services/api';

const ROLE_ICONS: Record<RoleName, React.ElementType> = {
  super_admin: ShieldCheck,
  company_manager: Briefcase,
  distributor: Building2,
  salesman: UserRound,
  retailer: Store,
  accountant: Calculator,
  delivery_staff: Truck,
};

const BigAction: React.FC<{
  label: string;
  desc: string;
  icon: React.ElementType;
  onClick: () => void;
}> = ({ label, desc, icon: Icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="text-left bg-white border-2 border-slate-200 hover:border-blue-600 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3 transition hover:shadow-md focus:outline-none focus:ring-4 focus:ring-blue-100"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-11 h-11 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm sm:text-base font-bold text-slate-900 leading-snug">{label}</p>
        <p className="text-xs sm:text-sm text-slate-600 leading-snug mt-0.5">{desc}</p>
      </div>
    </div>
    <ArrowRight className="w-5 h-5 text-blue-700 shrink-0" />
  </button>
);

export const HomePage: React.FC = () => {
  const { db, currentUser, currentRole, isPreviewMode, setActiveTab, openUsersByRole, getRetailerPendingAmount } = useDms();
  if (!currentUser || !currentRole) return null;

  const roleMeta = ROLES_BY_ID[currentRole];
  const pendingPrimary = db.orders.filter((o) => o.type === 'P' && o.status === 'Submitted').length;
  const pendingSecondary = db.orders.filter((o) => o.type === 'S' && o.status === 'Submitted').length;
  const pendingClaims = db.claims.filter((c) => c.status === 'Pending').length;
  const pendingDist = db.distributors.filter((d) => d.status === 'Pending').length;
  const activeDeliveries = db.dispatches.filter((d) => d.status !== 'Delivered').length;
  const unpaidTotal = db.invoices
    .filter((i) => i.status !== 'Paid')
    .reduce((s, i) => s + (i.total - i.paid_amount), 0);
  const lowStockCount = db.products.filter((p) => {
    const qty = db.batches.filter((b) => b.product_id === p.id).reduce((s, b) => s + b.qty, 0);
    return qty <= p.reorder_level;
  }).length;
  const nearExpiryCount = db.batches.filter((b) => b.qty > 0 && daysBetween(new Date().toISOString().slice(0, 10), b.expiry) <= 90).length;

  const go = (tab: TabId) => () => setActiveTab(tab);

  const retailerId = currentUser.linked_entity_id || 'RET-1';
  const myRetailerBalance = getRetailerPendingAmount(retailerId);
  const myShopOrders = db.orders.filter((o) => o.type === 'S' && o.from_id === retailerId);

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Hello, ${currentUser.name}`}
        subtitle={`You are logged in as ${roleMeta.name}. Tap any action below to get started.`}
      />

      {/* Role-Specific Big Stats */}
      {currentRole === 'super_admin' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            <StatCard label="Total Users" value={db.users.length} tone="blue" icon={<Users className="w-6 h-6" />} />
            <StatCard label="Distributors" value={db.distributors.length} hint={`${pendingDist} waiting approval`} tone="amber" icon={<Building2 className="w-6 h-6" />} />
            <StatCard label="Products" value={db.products.length} tone="green" icon={<Package className="w-6 h-6" />} />
          </div>

          {!isPreviewMode && (
            <Card className="space-y-3 border-emerald-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    User &amp; Role Management
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600">
                    View registered users across all 7 roles, inspect profiles, or preview dashboards.
                  </p>
                </div>
                <Button variant="outline" onClick={() => openUsersByRole('all')}>
                  <Users className="w-4 h-4" />
                  All Users ({db.users.length})
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {ROLE_LIST.map((role) => {
                  const Icon = ROLE_ICONS[role.id];
                  const roleUsers = db.users.filter((u) => u.role_id === role.id);
                  const activeCount = roleUsers.filter((u) => u.status === 'Active').length;
                  return (
                    <div
                      key={role.id}
                      className="rounded-xl border-2 border-slate-200 hover:border-emerald-600 bg-white p-3.5 flex flex-col justify-between gap-3 transition hover:shadow-sm"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${role.iconBg}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                            {role.name}
                          </h3>
                          <p className="text-xs text-slate-600 mt-0.5">
                            <strong className="text-emerald-800">{roleUsers.length}</strong>{' '}
                            {roleUsers.length === 1 ? 'user' : 'users'} ({activeCount} active)
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => openUsersByRole(role.id)}
                        className="w-full border-emerald-600 text-emerald-800 hover:bg-emerald-700 hover:text-white"
                      >
                        View Users
                        <ArrowRight className="w-4 h-4" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}

      {currentRole === 'company_manager' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label="Orders Waiting" value={pendingPrimary} hint="From distributors" tone="amber" icon={<ShoppingCart className="w-6 h-6" />} />
          <StatCard label="Claims Waiting" value={pendingClaims} hint="To approve or reject" tone="red" icon={<Tag className="w-6 h-6" />} />
          <StatCard label="Distributors Waiting" value={pendingDist} tone="blue" icon={<Building2 className="w-6 h-6" />} />
          <StatCard label="Active Products" value={db.products.filter((p) => p.status === 'Active').length} tone="green" icon={<Package className="w-6 h-6" />} />
        </div>
      )}

      {currentRole === 'distributor' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard label="New Shop Orders" value={pendingSecondary} hint="Ready to bill" tone="amber" icon={<ClipboardList className="w-6 h-6" />} />
          <StatCard label="Low Stock Items" value={lowStockCount} hint={`${nearExpiryCount} expiring soon`} tone={lowStockCount > 0 ? 'red' : 'green'} icon={<AlertTriangle className="w-6 h-6" />} />
          <StatCard label="Unpaid Bills" value={formatMoney(unpaidTotal)} hint="Total pending money" tone="blue" icon={<Receipt className="w-6 h-6" />} />
          <StatCard label="Deliveries Open" value={activeDeliveries} tone="slate" icon={<Truck className="w-6 h-6" />} />
        </div>
      )}

      {currentRole === 'salesman' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <StatCard label="My Shops" value={db.retailers.length} hint={`${db.beats.length} daily routes`} tone="blue" icon={<Store className="w-6 h-6" />} />
          <StatCard label="Orders Taken" value={db.orders.filter((o) => o.type === 'S').length} tone="green" icon={<ClipboardList className="w-6 h-6" />} />
          <StatCard label="Money to Collect" value={formatMoney(db.invoices.filter((i) => i.order_type === 'S' && i.status !== 'Paid').reduce((s, i) => s + (i.total - i.paid_amount), 0))} tone="amber" icon={<Receipt className="w-6 h-6" />} />
        </div>
      )}

      {currentRole === 'retailer' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <StatCard label="My Orders" value={myShopOrders.length} tone="blue" icon={<ClipboardList className="w-6 h-6" />} />
          <StatCard label="Balance to Pay" value={formatMoney(myRetailerBalance)} tone={myRetailerBalance > 0 ? 'amber' : 'green'} icon={<Receipt className="w-6 h-6" />} />
          <StatCard label="Active Offers" value={db.schemes.filter((s) => s.status === 'Active').length} hint="Auto applied on order" tone="green" icon={<Tag className="w-6 h-6" />} />
        </div>
      )}

      {currentRole === 'accountant' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <StatCard label="Money Pending" value={formatMoney(unpaidTotal)} tone="amber" icon={<Receipt className="w-6 h-6" />} />
          <StatCard label="Total Collected" value={formatMoney(db.payments.reduce((s, p) => s + p.amount, 0))} tone="green" icon={<Receipt className="w-6 h-6" />} />
          <StatCard label="Credit Notes" value={db.credit_notes.length} tone="blue" icon={<Tag className="w-6 h-6" />} />
        </div>
      )}

      {currentRole === 'delivery_staff' && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <StatCard label="To Deliver Now" value={activeDeliveries} tone="amber" icon={<Truck className="w-6 h-6" />} />
          <StatCard label="Delivered" value={db.dispatches.filter((d) => d.status === 'Delivered').length} tone="green" icon={<Truck className="w-6 h-6" />} />
        </div>
      )}

      {/* Big Simple Action Buttons */}
      <Card>
        <h2 className="text-base sm:text-lg font-bold text-slate-900 mb-3">What would you like to do?</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {currentRole === 'super_admin' && (
            <>
              <BigAction label="Manage Users & Roles" desc="Add people and set who can open what" icon={Users} onClick={go('users')} />
              <BigAction label="Manage Distributors" desc="Approve or block distributors" icon={Building2} onClick={go('distributors')} />
              <BigAction label="Products & Prices" desc="Add items, rates and GST %" icon={Package} onClick={go('products')} />
              <BigAction label="Company Settings" desc="Company details, billing prefixes & activity log" icon={Settings} onClick={go('settings')} />
              <BigAction label="Barcode Scanner" desc="Monitor product barcodes, stock & activity" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'company_manager' && (
            <>
              <BigAction label="Check Company Orders" desc="Approve or send distributor orders" icon={ShoppingCart} onClick={go('primary_orders')} />
              <BigAction label="Approve Distributors" desc="Review pending distributor requests" icon={Building2} onClick={go('distributors')} />
              <BigAction label="Offers & Claims" desc="Create offers or approve claims" icon={Tag} onClick={go('offers_claims')} />
              <BigAction label="View Simple Reports" desc="Sales, GST and pending money" icon={BarChart3} onClick={go('reports')} />
              <BigAction label="Barcode Scanner" desc="Verify products & dispatch orders" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'distributor' && (
            <>
              <BigAction label="Buy from Company" desc="Order stock or mark goods received" icon={ShoppingCart} onClick={go('primary_orders')} />
              <BigAction label="Shop Orders" desc="Make bills and send to delivery" icon={ClipboardList} onClick={go('secondary_orders')} />
              <BigAction label="Check My Stock" desc="See batch expiry and add stock" icon={Boxes} onClick={go('stock')} />
              <BigAction label="Bills & Money" desc="Print bills and record payments" icon={Receipt} onClick={go('bills_payments')} />
              <BigAction label="Barcode Scanner" desc="Receive stock (GRN), check batches & bill orders" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'salesman' && (
            <>
              <BigAction label="Shops & Daily Route" desc="See shops assigned to your route" icon={Store} onClick={go('retailers')} />
              <BigAction label="Take New Order" desc="Place an order for a shop" icon={ClipboardList} onClick={go('secondary_orders')} />
              <BigAction label="Collect Payment" desc="Record cash, UPI or cheque" icon={Receipt} onClick={go('bills_payments')} />
              <BigAction label="Barcode Scanner" desc="Check distributor stock & add items to shop order" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'retailer' && (
            <>
              <BigAction label="Order Items" desc="Pick items and place order easily" icon={ClipboardList} onClick={go('secondary_orders')} />
              <BigAction label="My Bills & Balance" desc="See old bills and what you owe" icon={Receipt} onClick={go('bills_payments')} />
              <BigAction label="Barcode Scanner" desc="Check item price, order or track your order" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'accountant' && (
            <>
              <BigAction label="Bills & Payments" desc="Record Cash, UPI or Bank payment" icon={Receipt} onClick={go('bills_payments')} />
              <BigAction label="Credit Notes" desc="See approved claim adjustments" icon={Tag} onClick={go('credit_notes')} />
              <BigAction label="GST & Ageing Reports" desc="Download CSV or print summary" icon={BarChart3} onClick={go('reports')} />
              <BigAction label="Barcode Scanner" desc="Verify invoices, balances & credit notes" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
          {currentRole === 'delivery_staff' && (
            <>
              <BigAction label="Open My Deliveries" desc="See addresses and confirm drop-off" icon={Truck} onClick={go('deliveries')} />
              <BigAction label="Barcode Scanner" desc="Scan assigned order/package & confirm POD" icon={ScanBarcode} onClick={go('scanner')} />
            </>
          )}
        </div>
      </Card>
    </div>
  );
};
