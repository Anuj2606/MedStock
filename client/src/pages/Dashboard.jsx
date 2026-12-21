import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { ErrorMessage } from '../components/Feedback.jsx';
import { SkeletonCards, SkeletonRows } from '../components/Skeleton.jsx';
import Pagination from '../components/Pagination.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { friendlyMessage } from '../utils/errors.js';
import {
  expiryCountdown,
  formatDate,
  getDaysLeftInIST,
  getSupplierChannels,
} from '../utils/batchStatus.js';

const EXPIRED_PAGE_SIZE = 2;
const LOW_STOCK_PAGE_SIZE = 3;

export default function Dashboard({ token, onNavigate, onRecordSale, onDraftRestock }) {
  const [dashboard, setDashboard] = useState(null);
  const [expiringSearch, setExpiringSearch] = useState('');
  const [expiredPage, setExpiredPage] = useState(1);
  const [expiringPage, setExpiringPage] = useState(1);
  const [lowPage, setLowPage] = useState(1);
  const toast = useToast();
  const [removingId, setRemovingId] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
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

  const expiredItems = dashboard?.lists?.expired || [];
  const lowStockItems = dashboard?.lists?.lowStock || [];

  const filteredExpiring = useMemo(() => {
    const items = dashboard?.lists?.expiring || [];
    const term = expiringSearch.trim().toLowerCase();
    if (!term) return items;
    return items.filter((medicine) =>
      `${medicine.name} ${medicine.batchNo}`.toLowerCase().includes(term),
    );
  }, [dashboard, expiringSearch]);

  const expiringPageSize = expiredItems.length === 0 ? 5 : 3;

  const expiredTotalPages = Math.max(1, Math.ceil(expiredItems.length / EXPIRED_PAGE_SIZE));
  const expiringTotalPages = Math.max(1, Math.ceil(filteredExpiring.length / expiringPageSize));
  const lowTotalPages = Math.max(1, Math.ceil(lowStockItems.length / LOW_STOCK_PAGE_SIZE));

  const safeExpiredPage = Math.min(expiredPage, expiredTotalPages);
  const safeExpiringPage = Math.min(expiringPage, expiringTotalPages);
  const safeLowPage = Math.min(lowPage, lowTotalPages);

  const visibleExpired = expiredItems.slice(
    (safeExpiredPage - 1) * EXPIRED_PAGE_SIZE,
    safeExpiredPage * EXPIRED_PAGE_SIZE,
  );
  const visibleExpiring = filteredExpiring.slice(
    (safeExpiringPage - 1) * expiringPageSize,
    safeExpiringPage * expiringPageSize,
  );
  const visibleLow = lowStockItems.slice(
    (safeLowPage - 1) * LOW_STOCK_PAGE_SIZE,
    safeLowPage * LOW_STOCK_PAGE_SIZE,
  );

  async function removeExpired(medicine) {
    setRemovingId(medicine._id);
    try {
      await api(`/medicines/${medicine._id}`, { token, method: 'DELETE' });
      setConfirmRemove(null);
      toast.success(`Removed expired batch ${medicine.batchNo}.`);
      await load();
    } catch (requestError) {
      setConfirmRemove(null);
      toast.error(friendlyMessage(requestError));
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Compact Page Header */}
      <section className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="page-title">Dashboard</h1>
          <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
            Expired, expiring, and low-stock medicines.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="button-secondary"
            type="button"
            onClick={load}
            disabled={loading}
            aria-label="Refresh dashboard"
          >
            <span className="material-symbols-outlined text-[17px] text-on-surface-variant" aria-hidden="true">
              refresh
            </span>
            <span className="hidden sm:inline">{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <button
            className="button-primary py-1.5"
            type="button"
            onClick={() => onRecordSale?.('')}
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              point_of_sale
            </span>
            <span>Record sale</span>
          </button>
        </div>
      </section>

      <div className="shrink-0 space-y-2 empty:hidden">
        <ErrorMessage error={error} />
      </div>

      {loading && !dashboard ? (
        <div className="space-y-3">
          <SkeletonCards count={3} label="Loading dashboard…" />
          <SkeletonRows rows={5} label="Loading dashboard lists…" />
        </div>
      ) : dashboard ? (
        <>
          {/* Compact Urgent Summary Row */}
          <section aria-label="Urgency summary" className="grid shrink-0 grid-cols-3 gap-3">
            <div className="flex flex-col justify-between rounded-lg border border-error bg-surface-container-lowest px-4 py-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-title text-[14px] font-semibold text-on-surface">Expired</span>
                <StatusBadge variant="expired">Sales blocked</StatusBadge>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <p className="font-headline text-[24px] font-bold leading-7 tabular-nums text-error">
                  {dashboard.counts.expired}
                </p>
                <p className="hidden font-body text-label-sm text-on-surface-variant sm:block">
                  Cannot be sold
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-warning bg-surface-container-lowest px-4 py-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-title text-[14px] font-semibold text-on-surface">
                  Expiring ≤ 30 days
                </span>
                <StatusBadge variant="expiring">Sell first</StatusBadge>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <p className="font-headline text-[24px] font-bold leading-7 tabular-nums text-warning">
                  {dashboard.counts.expiring}
                </p>
                <p className="hidden font-body text-label-sm text-on-surface-variant sm:block">
                  Oldest batch first
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-secondary bg-surface-container-lowest px-4 py-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-title text-[14px] font-semibold text-on-surface">Low stock</span>
                <StatusBadge variant="low">Reorder needed</StatusBadge>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <p className="font-headline text-[24px] font-bold leading-7 tabular-nums text-secondary">
                  {dashboard.counts.lowStock}
                </p>
                <p className="hidden font-body text-label-sm text-on-surface-variant sm:block">
                  Needs restock
                </p>
              </div>
            </div>
          </section>

          {/* Split Command Center */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden lg:grid-cols-12">
            {/* Primary Triage Column (8 cols) */}
            <div className="flex min-h-0 flex-col gap-3 overflow-hidden lg:col-span-8">
              {/* Expired Batches */}
              <section className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b border-surface-container-high px-4 py-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-error" aria-hidden="true">
                      error
                    </span>
                    <h2 className="font-headline text-[16px] font-semibold text-on-surface">
                      Expired batches
                    </h2>
                    <span className="rounded-full bg-error-container px-2 py-0.5 font-mono text-mono-sm tabular-nums text-on-error-container">
                      {dashboard.counts.expired}
                    </span>
                  </div>
                  <p className="font-body text-label-sm text-on-surface-variant">
                    Blocked from sale
                  </p>
                </div>

                {expiredItems.length === 0 ? (
                  <p className="px-4 py-3 text-center font-body text-body-md text-on-surface-variant">
                    No expired batches on the shelf.
                  </p>
                ) : (
                  <>
                    <div className="min-h-0 overflow-x-auto">
<table className="w-full min-w-[640px] table-fixed text-left">
                      <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container-low">
                        <tr>
                          <th scope="col" className="w-[40%] px-4 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Medicine / Batch
                          </th>
                          <th scope="col" className="w-[18%] px-3 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Expired on
                          </th>
                          <th scope="col" className="w-[26%] px-3 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Status
                          </th>
                          <th scope="col" className="w-[16%] px-4 py-1.5 text-right font-label text-[11px] uppercase text-on-surface-variant">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-container-high">
                        {visibleExpired.map((medicine) => {
                          const daysAgo = Math.abs(getDaysLeftInIST(medicine.expiryDate));
                          return (
                            <tr key={medicine._id} className="hover:bg-surface-container-low">
                              <td className="px-4 py-2">
                                <p className="truncate font-label text-body-md font-bold text-on-surface">
                                  {medicine.name}
                                </p>
                                <p className="truncate font-mono text-[11px] text-on-surface-variant">
                                  {medicine.batchNo} · {medicine.quantity} units
                                </p>
                              </td>
                              <td className="px-3 py-2 font-mono text-mono-sm tabular-nums text-on-surface">
                                {formatDate(medicine.expiryDate)}
                                <p className="font-body text-[11px] text-on-surface-variant">
                                  {expiryCountdown(medicine.expiryDate)}
                                </p>
                              </td>
                              <td className="px-3 py-2">
                                <StatusBadge variant="expired">
                                  {daysAgo === 0 ? 'Expired today' : `Expired ${daysAgo}d ago`}
                                </StatusBadge>
                              </td>
                              <td className="px-4 py-2 text-right">
                                <button
                                  type="button"
                                  className="button-small-danger"
                                  disabled={removingId === medicine._id}
                                  onClick={() => setConfirmRemove(medicine)}
                                >
                                  {removingId === medicine._id ? '…' : 'Remove'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
</div>
                    <Pagination
                      page={safeExpiredPage}
                      totalPages={expiredTotalPages}
                      totalItems={expiredItems.length}
                      itemLabel="batches"
                      onChange={setExpiredPage}
                    />
                  </>
                )}
              </section>

              {/* Expiring Within 30 Days */}
              <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-surface-container-high px-4 py-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
                      schedule
                    </span>
                    <h2 className="font-headline text-[16px] font-semibold text-on-surface">
                      Expiring within 30 days
                    </h2>
                    <span className="rounded-full bg-warning-container px-2 py-0.5 font-mono text-mono-sm tabular-nums text-on-warning-container">
                      {dashboard.counts.expiring}
                    </span>
                  </div>
                  <div className="relative w-52">
                    <span
                      className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-on-surface-variant"
                      aria-hidden="true"
                    >
                      search
                    </span>
                    <input
                      type="search"
                      aria-label="Filter expiring batches"
                      placeholder="Filter batch…"
                      value={expiringSearch}
                      onChange={(event) => {
                        setExpiringSearch(event.target.value);
                        setExpiringPage(1);
                      }}
                      className="w-full rounded-md border border-outline-variant bg-surface-container-lowest py-1 pl-8 pr-2.5 font-body text-[13px] text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>

                {dashboard.lists.expiring.length === 0 ? (
                  <p className="flex flex-1 items-center justify-center px-4 font-body text-body-md text-on-surface-variant">
                    No batches expiring in the next 30 days.
                  </p>
                ) : filteredExpiring.length === 0 ? (
                  <p className="flex flex-1 items-center justify-center px-4 font-body text-body-md text-on-surface-variant">
                    No expiring batches match your filter.
                  </p>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col justify-between">
                    <div className="min-h-0 overflow-x-auto">
<table className="w-full min-w-[640px] table-fixed text-left">
                      <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container-low">
                        <tr>
                          <th scope="col" className="w-[34%] px-4 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Medicine / Batch
                          </th>
                          <th scope="col" className="w-[16%] px-3 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Expiry
                          </th>
                          <th scope="col" className="w-[16%] px-3 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Days left
                          </th>
                          <th scope="col" className="w-[19%] px-3 py-1.5 font-label text-[11px] uppercase text-on-surface-variant">
                            Note
                          </th>
                          <th scope="col" className="w-[15%] px-4 py-1.5 text-right font-label text-[11px] uppercase text-on-surface-variant">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-container-high">
                        {visibleExpiring.map((medicine) => (
                          <tr key={medicine._id} className="hover:bg-surface-container-low">
                            <td className="px-4 py-2">
                              <p className="truncate font-label text-body-md font-bold text-on-surface">
                                {medicine.name}
                              </p>
                              <p className="truncate font-mono text-[11px] text-on-surface-variant">
                                {medicine.batchNo} · {medicine.quantity} units
                              </p>
                            </td>
                            <td className="px-3 py-2 font-mono text-mono-sm tabular-nums text-on-surface">
                              {formatDate(medicine.expiryDate)}
                              <p className="font-body text-[11px] text-on-surface-variant">
                                {expiryCountdown(medicine.expiryDate)}
                              </p>
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge variant="expiring" icon={null}>
                                {medicine.daysLeft === 0 ? 'Today' : `${medicine.daysLeft}d left`}
                              </StatusBadge>
                            </td>
                            <td className="truncate px-3 py-2 font-body text-[13px] text-on-surface-variant">
                              {medicine.actionNeeded}
                            </td>
                            <td className="px-4 py-2 text-right">
                              <button
                                type="button"
                                className="button-small"
                                onClick={() => onRecordSale?.(medicine._id)}
                              >
                                Record sale
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
</div>
                    <Pagination
                      page={safeExpiringPage}
                      totalPages={expiringTotalPages}
                      totalItems={filteredExpiring.length}
                      itemLabel="batches"
                      onChange={setExpiringPage}
                    />
                  </div>
                )}
              </section>
            </div>

            {/* Right Rail: Low Stock & Ask Doosey (4 cols) */}
            <aside className="flex min-h-0 flex-col gap-3 overflow-hidden lg:col-span-4">
              <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-surface-container-high px-4 py-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-secondary" aria-hidden="true">
                      inventory_2
                    </span>
                    <h2 className="font-headline text-[16px] font-semibold text-on-surface">
                      Low stock
                    </h2>
                  </div>
                  <span className="rounded-full bg-secondary-container px-2 py-0.5 font-mono text-mono-sm tabular-nums text-on-secondary-container">
                    {dashboard.counts.lowStock}
                  </span>
                </div>

                {lowStockItems.length === 0 ? (
                  <p className="flex flex-1 items-center justify-center px-4 text-center font-body text-body-md text-on-surface-variant">
                    All batches are above reorder level.
                  </p>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col justify-between">
                    <ul className="divide-y divide-surface-container-high">
                      {visibleLow.map((medicine) => (
                        <li key={medicine._id} className="flex flex-col gap-1.5 px-4 py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-label text-body-md font-bold text-on-surface">
                                {medicine.name}
                              </p>
                              <p className="truncate font-mono text-[11px] text-on-surface-variant">
                                {medicine.batchNo}
                                {medicine.supplierName ? ` · ${medicine.supplierName}` : ''}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-secondary-container px-2 py-0.5 font-mono text-[11px] tabular-nums text-on-secondary-container">
                              {medicine.quantity} / {medicine.reorderLevel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-body text-[12px] text-on-surface-variant">
                              {getSupplierChannels(medicine)}
                            </span>
                            <button
                              type="button"
                              className="button-small-primary"
                              onClick={() => onDraftRestock?.(medicine._id)}
                            >
                              Draft restock
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <Pagination
                      page={safeLowPage}
                      totalPages={lowTotalPages}
                      totalItems={lowStockItems.length}
                      itemLabel="items"
                      onChange={setLowPage}
                    />
                  </div>
                )}
              </section>

              <section className="shrink-0 rounded-lg border border-outline-variant bg-primary-tint/50 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                        smart_toy
                      </span>
                      <h2 className="font-title text-[14px] font-semibold text-on-primary-tint">
                        Ask Doosey
                      </h2>
                    </div>
                    <p className="mt-0.5 font-body text-[12px] text-on-surface-variant">
                      Check stock or draft restocks.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('assistant')}
                    className="button-outline-primary shrink-0 text-label-sm"
                  >
                    <span>Open</span>
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </section>
            </aside>
          </div>
        </>
      ) : !error ? (
        <p className="py-6 text-center font-body text-body-md text-on-surface-variant">
          Dashboard data is unavailable.
        </p>
      ) : null}

      {confirmRemove && (
        <ConfirmDialog
          title="Remove this expired batch?"
          message={`Remove expired batch ${confirmRemove.name} (${confirmRemove.batchNo}) from your stock? This cannot be undone.`}
          confirmLabel="Remove batch"
          busyLabel="Removing…"
          danger
          busy={removingId === confirmRemove._id}
          onConfirm={() => removeExpired(confirmRemove)}
          onCancel={() => setConfirmRemove(null)}
        />
      )}
    </div>
  );
}
