import { useState } from 'react';
import Assistant from './pages/Assistant.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';
import Medicines from './pages/Medicines.jsx';
import Restock from './pages/Restock.jsx';
import Sales from './pages/Sales.jsx';

const pages = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'medicines', label: 'Medicines' },
  { id: 'sales', label: 'Sales' },
  { id: 'restock', label: 'Restock' },
  { id: 'assistant', label: 'Doosey' },
];

function Page({ page, token, assistantDraftId, onOpenDraft }) {
  if (page === 'medicines') return <Medicines token={token} />;
  if (page === 'sales') return <Sales token={token} />;
  if (page === 'restock') return <Restock token={token} draftId={assistantDraftId} />;
  if (page === 'assistant') return <Assistant token={token} onOpenDraft={onOpenDraft} />;
  return <Dashboard token={token} />;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('medstock-token'));
  const [page, setPage] = useState('dashboard');
  const [assistantDraftId, setAssistantDraftId] = useState('');

  function login(nextToken) {
    localStorage.setItem('medstock-token', nextToken);
    setToken(nextToken);
  }

  function logout() {
    localStorage.removeItem('medstock-token');
    setToken(null);
  }

  function openRestockDraft(draftId) {
    setAssistantDraftId(draftId);
    setPage('restock');
  }

  if (!token) return <Login onLogin={login} />;

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint font-bold text-leaf">M</div>
            <div>
              <p className="font-semibold leading-tight text-ink">MedStock</p>
              <p className="text-xs text-muted">Pharmacy inventory</p>
            </div>
          </div>
          <button className="button-secondary ml-auto sm:order-3" type="button" onClick={logout}>Sign out</button>
          <nav className="order-3 flex w-full gap-1 overflow-x-auto sm:order-2 sm:w-auto" aria-label="Main navigation">
            {pages.map(({ id, label }) => (
              <button
                className={page === id ? 'nav-link nav-link-active' : 'nav-link'}
                type="button"
                key={id}
                onClick={() => setPage(id)}
                aria-current={page === id ? 'page' : undefined}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Page
          page={page}
          token={token}
          assistantDraftId={assistantDraftId}
          onOpenDraft={openRestockDraft}
        />
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-8 text-xs text-muted sm:px-6 lg:px-8">
        MedStock · Pharmacy stock and expiry tracker
      </footer>
    </div>
  );
}
