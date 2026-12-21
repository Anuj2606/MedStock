import { useEffect, useState } from 'react';
import Assistant from './pages/Assistant.jsx';
import Account from './pages/Account.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ExpiryLoss from './pages/ExpiryLoss.jsx';
import Login from './pages/Login.jsx';
import Medicines from './pages/Medicines.jsx';
import Restock from './pages/Restock.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Sales from './pages/Sales.jsx';
import SupplierOrder from './pages/SupplierOrder.jsx';

const pages = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'medicines', label: 'Medicines' },
  { id: 'sales', label: 'Sales' },
  { id: 'expiry-loss', label: 'Expiry loss', icon: 'monitoring' },
  { id: 'restock', label: 'Restock' },
  { id: 'assistant', label: 'Doosey', icon: 'smart_toy' },
  { id: 'account', label: 'Account', icon: 'manage_accounts' },
];

const pagePaths = {
  dashboard: '/',
  medicines: '/medicines',
  sales: '/sales',
  'expiry-loss': '/expiry-loss',
  restock: '/restock',
  'live-orders': '/live-orders',
  assistant: '/assistant',
  account: '/account',
};

const pageByPath = Object.fromEntries(
  Object.entries(pagePaths).map(([page, path]) => [path, page]),
);

function getPageFromPathname() {
  return pageByPath[window.location.pathname.replace(/\/+$/, '') || '/'] || 'dashboard';
}

function Page({
  page,
  token,
  assistantDraftId,
  selectedMedicineId,
  onOpenDraft,
  onNavigate,
  onRecordSale,
  onDraftRestock,
  onTokenChange,
}) {
  if (page === 'medicines') {
    return <Medicines token={token} initialFocusId={selectedMedicineId} />;
  }
  if (page === 'sales') {
    return <Sales token={token} initialMedicineId={selectedMedicineId} />;
  }
  if (page === 'expiry-loss') {
    return <ExpiryLoss token={token} />;
  }
  if (page === 'restock' || page === 'live-orders') {
    return (
      <Restock
        token={token}
        draftId={assistantDraftId}
        initialMedicineId={selectedMedicineId}
        focusLiveOrders={page === 'live-orders'}
        onOpenLiveOrders={() => onNavigate('live-orders')}
      />
    );
  }
  if (page === 'assistant') {
    return <Assistant token={token} onOpenDraft={onOpenDraft} />;
  }
  if (page === 'account') {
    return <Account token={token} onTokenChange={onTokenChange} />;
  }
  return (
    <Dashboard
      token={token}
      onNavigate={onNavigate}
      onRecordSale={onRecordSale}
      onDraftRestock={onDraftRestock}
    />
  );
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('medstock-token'));
  const [page, setPage] = useState(getPageFromPathname);
  const [assistantDraftId, setAssistantDraftId] = useState('');
  const [selectedMedicineId, setSelectedMedicineId] = useState('');
  const isResetPasswordPage = window.location.pathname.replace(/\/+$/, '') === '/reset-password';
  const isSupplierOrderPage = window.location.pathname.replace(/\/+$/, '') === '/supplier/order';

  useEffect(() => {
    function handleSessionEnded() {
      localStorage.removeItem('medstock-token');
      setToken(null);
    }

    window.addEventListener('medstock:session-ended', handleSessionEnded);
    return () => window.removeEventListener('medstock:session-ended', handleSessionEnded);
  }, []);

  useEffect(() => {
    function handlePopState() {
      setPage(getPageFromPathname());
      setAssistantDraftId('');
      setSelectedMedicineId('');
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function login(nextToken) {
    localStorage.setItem('medstock-token', nextToken);
    setToken(nextToken);
  }

  function updateToken(nextToken) {
    localStorage.setItem('medstock-token', nextToken);
    setToken(nextToken);
  }

  function logout() {
    localStorage.removeItem('medstock-token');
    setToken(null);
  }

  function showPage(nextPage) {
    const path = pagePaths[nextPage];
    if (path && window.location.pathname !== path) {
      window.history.pushState({ medstockIndex: (window.history.state?.medstockIndex || 0) + 1 }, '', path);
    }
    setPage(nextPage);
  }

  function goBack() {
    if ((window.history.state?.medstockIndex || 0) > 0) {
      window.history.back();
      return;
    }
    setAssistantDraftId('');
    setSelectedMedicineId('');
    showPage('dashboard');
  }

  function navigate(nextPage) {
    setAssistantDraftId('');
    setSelectedMedicineId('');
    showPage(nextPage);
  }

  function openRestockDraft(draftId) {
    setSelectedMedicineId('');
    setAssistantDraftId(draftId);
    showPage('restock');
  }

  function openSaleForMedicine(medicineId = '') {
    setAssistantDraftId('');
    setSelectedMedicineId(medicineId);
    showPage('sales');
  }

  function openRestockForMedicine(medicineId = '') {
    setAssistantDraftId('');
    setSelectedMedicineId(medicineId);
    showPage('restock');
  }

  if (isResetPasswordPage) return <ResetPassword />;
  if (isSupplierOrderPage) return <SupplierOrder />;
  if (!token) return <Login onLogin={login} />;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface-container-lowest focus:px-3 focus:py-2 focus:font-label focus:text-label-lg focus:text-primary focus:shadow-sm"
      >
        Skip to main content
      </a>
      <header className="shrink-0 border-b border-outline-variant bg-surface-container-lowest">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex shrink-0 items-center gap-2.5">
            {page !== 'dashboard' && (
              <button
                type="button"
                onClick={goBack}
                aria-label="Go back"
                title="Go back"
                className="flex h-9 w-9 items-center justify-center rounded-md border border-outline-variant bg-surface-container-lowest text-primary transition-colors duration-state-change hover:bg-primary-tint hover:text-on-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  arrow_back
                </span>
              </button>
            )}
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-on-primary shadow-sm">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                local_pharmacy
              </span>
            </div>
            <p className="font-headline text-[16px] font-semibold leading-tight text-on-surface">MedStock</p>
          </div>

          <nav
            className="no-scrollbar flex items-center gap-1 overflow-x-auto"
            aria-label="Main navigation"
          >
            {pages.map(({ id, label, icon }) => {
              const active = page === id || (id === 'restock' && page === 'live-orders');
              return (
                <button
                  className={active ? 'nav-link nav-link-active' : 'nav-link'}
                  type="button"
                  key={id}
                  onClick={() => navigate(id)}
                  aria-current={active ? 'page' : undefined}
                >
                  {icon && (
                    <span
                      className={`material-symbols-outlined text-[17px] ${active ? '' : 'text-primary'}`}
                      aria-hidden="true"
                    >
                      {icon}
                    </span>
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <button className="button-secondary shrink-0" type="button" onClick={logout} aria-label="Sign out">
            <span className="material-symbols-outlined text-[17px] text-on-surface-variant" aria-hidden="true">
              logout
            </span>
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto focus:outline-none flex min-h-0 w-full max-w-7xl flex-1 flex-col overflow-hidden px-4 py-3 sm:px-6 lg:px-8">
        <Page
          page={page}
          token={token}
          assistantDraftId={assistantDraftId}
          selectedMedicineId={selectedMedicineId}
          onOpenDraft={openRestockDraft}
          onNavigate={navigate}
          onRecordSale={openSaleForMedicine}
          onDraftRestock={openRestockForMedicine}
          onTokenChange={updateToken}
        />
      </main>
    </div>
  );
}
