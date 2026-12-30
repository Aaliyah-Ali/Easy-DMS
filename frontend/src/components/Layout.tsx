import React, { useState } from 'react';
import {
  Home,
  Users,
  Building2,
  Package,
  ShoppingCart,
  ClipboardList,
  Boxes,
  Store,
  Receipt,
  FileMinus2,
  Tag,
  Truck,
  BarChart3,
  Settings,
  ScanBarcode,
  LogOut,
  Menu,
  X,
  Eye,
  KeyRound,
} from 'lucide-react';
import type { TabId } from '../types/schema';
import { getTabLabel, ROLES_BY_ID } from '../config/rbac';
import { useDms } from '../context/DmsContext';
import { ChangePasswordModal } from './ChangePasswordModal';

const TAB_ICONS: Record<TabId, React.ElementType> = {
  home: Home,
  users: Users,
  distributors: Building2,
  products: Package,
  primary_orders: ShoppingCart,
  secondary_orders: ClipboardList,
  stock: Boxes,
  retailers: Store,
  bills_payments: Receipt,
  credit_notes: FileMinus2,
  offers_claims: Tag,
  deliveries: Truck,
  reports: BarChart3,
  settings: Settings,
  scanner: ScanBarcode,
};

const SHORT_TAB_LABEL: Record<TabId, string> = {
  home: 'Home',
  users: 'Users',
  distributors: 'Distrib.',
  products: 'Items',
  primary_orders: 'Company',
  secondary_orders: 'Orders',
  stock: 'Stock',
  retailers: 'Shops',
  bills_payments: 'Bills',
  credit_notes: 'Notes',
  offers_claims: 'Claims',
  deliveries: 'Delivery',
  reports: 'Reports',
  settings: 'Settings',
  scanner: 'Scan',
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    authUser,
    currentUser,
    currentRole,
    isPreviewMode,
    previewUser,
    exitPreviewMode,
    allowedTabs,
    activeTab,
    setActiveTab,
    logout,
  } = useDms();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  if (!authUser || !currentUser || !currentRole) return null;
  const roleMeta = ROLES_BY_ID[currentRole];

  const handleNav = (tab: TabId) => {
    setActiveTab(tab);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Show up to 4 tabs directly in the phone bottom bar (+ "More" button when there are more)
  const hasMoreTabs = allowedTabs.length > 4;
  const mobileBarTabs = hasMoreTabs ? allowedTabs.slice(0, 4) : allowedTabs;

  const navContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className={`px-4 py-3.5 border-b border-slate-200 ${roleMeta.colorBg} ${roleMeta.colorText}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-lg font-extrabold leading-tight">Easy DMS</p>
            <p className="text-xs opacity-90 font-medium mt-0.5">{roleMeta.name}</p>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            className="lg:hidden w-9 h-9 rounded-xl flex items-center justify-center hover:bg-white/15"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <nav className="flex-1 p-2.5 space-y-1.5 overflow-y-auto scroll-touch">
        {allowedTabs.map((tab) => {
          const Icon = TAB_ICONS[tab];
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => handleNav(tab)}
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center gap-2.5 text-left text-sm sm:text-base font-semibold transition border-2 active:scale-[0.98] ${
                active
                  ? `${roleMeta.colorBg} ${roleMeta.colorText} ${roleMeta.colorBorder}`
                  : 'bg-white border-transparent text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span>{getTabLabel(tab, currentRole)}</span>
            </button>
          );
        })}
      </nav>

      {/* Big Sign Out Button (always reflects authenticated identity) */}
      <div className="p-2.5 border-t-2 border-slate-200 bg-slate-50 pb-safe">
        <div className="px-2 pb-2">
          <p className="text-sm font-bold text-slate-900 truncate">{authUser.name}</p>
          <p className="text-xs sm:text-sm text-slate-600 truncate">
            {isPreviewMode ? `Super Admin (${authUser.email})` : authUser.email}
          </p>
        </div>
        {isPreviewMode && (
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              exitPreviewMode();
            }}
            className="w-full min-h-[38px] mb-2 px-3 py-1.5 rounded-xl bg-amber-100 border-2 border-amber-400 hover:bg-amber-200 text-amber-950 font-bold text-xs flex items-center justify-center gap-1.5 transition"
          >
            <Eye className="w-3.5 h-3.5" />
            Exit Preview
          </button>
        )}
        {!isPreviewMode && (
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setChangePwdOpen(true);
            }}
            className="w-full min-h-[38px] mb-2 px-3 py-1.5 rounded-xl bg-white border-2 border-slate-300 hover:bg-emerald-50 hover:border-emerald-400 hover:text-emerald-900 active:scale-[0.98] text-slate-800 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition"
          >
            <KeyRound className="w-4 h-4" />
            Change Password
          </button>
        )}
        <button
          type="button"
          onClick={logout}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white border-2 border-slate-300 hover:bg-red-50 hover:border-red-300 hover:text-red-800 active:scale-[0.98] text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 transition"
        >
          <LogOut className="w-4 h-4" />
          Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[#F4F6F9] text-slate-900 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r-2 border-slate-200 no-print">
        {navContent}
      </aside>

      {/* Mobile Full Slide-Over Menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl">{navContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b-2 border-slate-200 px-3 sm:px-5 h-14 flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`lg:hidden inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-extrabold shrink-0 ${roleMeta.colorBg} ${roleMeta.colorText}`}
            >
              {roleMeta.short_label}
            </span>
            <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {getTabLabel(activeTab, currentRole)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {allowedTabs.includes('scanner') && activeTab !== 'scanner' && (
              <button
                type="button"
                onClick={() => handleNav('scanner')}
                className="min-h-[36px] px-2.5 py-1 rounded-xl border-2 border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-xs sm:text-sm font-bold text-emerald-900 flex items-center gap-1.5"
              >
                <ScanBarcode className="w-4 h-4" />
                <span className="hidden sm:inline">Scanner</span>
              </button>
            )}
            <span
              className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${roleMeta.iconBg}`}
            >
              {roleMeta.name}
            </span>
            {!isPreviewMode && (
              <button
                type="button"
                onClick={() => setChangePwdOpen(true)}
                className="min-h-[36px] px-2.5 py-1 rounded-xl border-2 border-slate-300 hover:bg-emerald-50 hover:border-emerald-400 hover:text-emerald-900 text-xs sm:text-sm font-semibold text-slate-800 flex items-center gap-1.5"
                aria-label="Change Password"
              >
                <KeyRound className="w-4 h-4" />
                <span className="hidden md:inline">Password</span>
              </button>
            )}
            <button
              type="button"
              onClick={logout}
              className="min-h-[36px] px-2.5 py-1 rounded-xl border-2 border-slate-300 hover:bg-slate-100 active:bg-slate-200 text-xs sm:text-sm font-semibold text-slate-800 flex items-center gap-1.5"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        {/* Preview Mode Banner */}
        {isPreviewMode && previewUser && (
          <div className="bg-amber-50 border-b-2 border-amber-300 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-950">
              <Eye className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Previewing: {roleMeta.name} Dashboard ({previewUser.name}) — Read-Only Mode
              </span>
            </div>
            <button
              type="button"
              onClick={exitPreviewMode}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold transition"
            >
              Exit Preview
            </button>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-5 lg:p-6 pb-24 lg:pb-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Native-Style Phone Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t-2 border-slate-200 px-1.5 pt-1.5 pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.08)] no-print"
      >
        <div className="flex items-stretch justify-around gap-1">
          {mobileBarTabs.map((tab) => {
            const Icon = TAB_ICONS[tab];
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => handleNav(tab)}
                className={`flex-1 min-w-0 min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition active:scale-95 ${
                  active ? `${roleMeta.iconBg} font-extrabold` : 'text-slate-600 hover:bg-slate-100 font-semibold'
                }`}
              >
                <Icon className="w-6 h-6 shrink-0" />
                <span className="text-[11px] leading-tight truncate max-w-full">
                  {SHORT_TAB_LABEL[tab]}
                </span>
              </button>
            );
          })}
          {hasMoreTabs && (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className={`flex-1 min-w-0 min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition active:scale-95 ${
                !mobileBarTabs.includes(activeTab)
                  ? `${roleMeta.iconBg} font-extrabold`
                  : 'text-slate-600 hover:bg-slate-100 font-semibold'
              }`}
            >
              <Menu className="w-6 h-6 shrink-0" />
              <span className="text-[11px] leading-tight">More</span>
            </button>
          )}
        </div>
      </nav>
      <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
    </div>
  );
};
