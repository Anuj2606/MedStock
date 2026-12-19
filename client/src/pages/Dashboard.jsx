import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';

const groups = [
  { key: 'expired', title: 'Expired' },
  { key: 'expiring', title: 'Expiring within 30 days' },
  { key: 'lowStock', title: 'Low stock' },
];

function StockList({ items }) {
  if (items.length === 0) return <EmptyState>All clear.</EmptyState>;

  return (
    <ul className="divide-y divide-slate-100">
      {items.slice(0, 5).map((medicine) => (
        <li className="flex items-start justify-between gap-4 py-3" key={medicine._id}>
          <div>
            <p className="font-medium text-ink">{medicine.name}</p>
            <p className="mt-0.5 text-xs text-muted">Batch {medicine.batchNo}</p>
          </div>
          <div className="shrink-0 text-right text-xs text-muted">
            <p>{medicine.quantity} in stock</p>
            <p className="mt-0.5">{medicine.expiryDate.slice(0, 10)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ExpiringList({ items }) {
  if (items.length === 0) return <EmptyState>All clear.</EmptyState>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Medicine / batch</th>
            <th className="px-3 py-2 font-medium">Expiry</th>
            <th className="px-3 py-2 font-medium">Days left</th>
            <th className="px-3 py-2 font-medium">Action needed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((medicine) => (
            <tr key={medicine._id}>
              <td className="px-3 py-3">
                <p className="font-medium text-ink">{medicine.name}</p>
                <p className="mt-0.5 text-xs text-muted">Batch {medicine.batchNo}</p>
              </td>
              <td className="px-3 py-3 text-ink">{medicine.expiryDate.slice(0, 10)}</td>
              <td className="px-3 py-3 font-semibold text-amber-700">
                {medicine.daysLeft === 0 ? 'Today' : medicine.daysLeft}
              </td>
              <td className="px-3 py-3 text-ink">{medicine.actionNeeded}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Dashboard({ token }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDashboard(await api('/dashboard', { token }));
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-leaf">Overview</p>
          <h1 className="page-title">Dashboard</h1>
        </div>
        <button className="button-secondary" type="button" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      <ErrorMessage error={error} />
      {loading && !dashboard ? <Loading label="Loading dashboard…" /> : dashboard && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {groups.map(({ key, title }) => (
              <article className="surface-card" key={key}>
                <p className="text-sm text-muted">{title}</p>
                <p className="mt-3 text-3xl font-semibold text-ink">{dashboard.counts[key]}</p>
                <p className="mt-1 text-xs text-muted">medicine batches</p>
              </article>
            ))}
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            {groups.map(({ key, title }) => (
              <article className="surface-card" key={key}>
                <div className="mb-1 flex items-center justify-between">
                  <h2 className="font-semibold text-ink">{title}</h2>
                  <span className="rounded-full bg-canvas px-2.5 py-1 text-xs text-muted">
                    {dashboard.counts[key]}
                  </span>
                </div>
                {key === 'expiring'
                  ? <ExpiringList items={dashboard.lists[key]} />
                  : <StockList items={dashboard.lists[key]} />}
              </article>
            ))}
          </div>
        </>
      )}
      {!loading && !dashboard && !error && <EmptyState>Dashboard data is unavailable.</EmptyState>}
    </section>
  );
}
