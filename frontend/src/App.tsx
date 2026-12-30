import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { DmsProvider, useDms } from './context/DmsContext';
import { Layout } from './components/Layout';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { ToastBar } from './components/ToastBar';
import { Button } from './components/ui';
import { EasyLoginPage } from './pages/EasyLoginPage';
import { HomePage } from './pages/dms/HomePage';
import { UsersPage } from './pages/dms/UsersPage';
import { DistributorsPage } from './pages/dms/DistributorsPage';
import { ProductsPage } from './pages/dms/ProductsPage';
import { PrimaryOrdersPage } from './pages/dms/PrimaryOrdersPage';
import { SecondaryOrdersPage } from './pages/dms/SecondaryOrdersPage';
import { StockPage } from './pages/dms/StockPage';
import { RetailersPage } from './pages/dms/RetailersPage';
import { BillsPaymentsPage, CreditNotesPage } from './pages/dms/BillsPaymentsPage';
import { OffersClaimsPage } from './pages/dms/OffersClaimsPage';
import { DeliveriesPage } from './pages/dms/DeliveriesPage';
import { ReportsPage } from './pages/dms/ReportsPage';
import { SettingsPage } from './pages/dms/SettingsPage';
import { BarcodeScannerPage } from './pages/dms/BarcodeScannerPage';

const AppShell: React.FC = () => {
  const { authUser, currentUser, currentRole, isBootstrapping, isPreviewMode, allowedTabs, activeTab, setActiveTab } = useDms();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-10 h-10 rounded-full border-4 border-emerald-200 border-t-emerald-700 animate-spin mb-3" />
        <p className="text-sm font-bold text-slate-800">Loading Easy DMS Workspace...</p>
        <p className="text-xs text-slate-500 mt-1">Verifying company session &amp; permissions</p>
        <ToastBar />
      </div>
    );
  }

  if (!authUser || !currentUser || !currentRole) {
    return (
      <>
        <EasyLoginPage />
        <ToastBar />
      </>
    );
  }

  const renderPage = () => {
    if (!allowedTabs.includes(activeTab)) {
      return (
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 text-center max-w-lg mx-auto my-8 space-y-3">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">Access Denied</h2>
          <p className="text-sm text-slate-600">
            Your role does not have permission to open this section.
          </p>
          <Button onClick={() => setActiveTab('home')}>
            Go to My Dashboard
          </Button>
        </div>
      );
    }

    switch (activeTab) {
      case 'home':
        return <HomePage />;
      case 'users':
        return authUser.role_id === 'super_admin' && !isPreviewMode ? <UsersPage /> : <HomePage />;
      case 'distributors':
        return <DistributorsPage />;
      case 'products':
        return <ProductsPage />;
      case 'primary_orders':
        return <PrimaryOrdersPage />;
      case 'secondary_orders':
        return <SecondaryOrdersPage />;
      case 'stock':
        return <StockPage />;
      case 'retailers':
        return <RetailersPage />;
      case 'bills_payments':
        return <BillsPaymentsPage />;
      case 'credit_notes':
        return <CreditNotesPage />;
      case 'offers_claims':
        return <OffersClaimsPage />;
      case 'deliveries':
        return <DeliveriesPage />;
      case 'reports':
        return <ReportsPage />;
      case 'settings':
        return <SettingsPage />;
      case 'scanner':
        return <BarcodeScannerPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <Layout>
      {renderPage()}
      <InvoicePrintModal />
      <ToastBar />
    </Layout>
  );
};

export function App() {
  return (
    <DmsProvider>
      <AppShell />
    </DmsProvider>
  );
}

export default App;
