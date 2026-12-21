import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import { getTodayISTString } from '../utils/batchStatus.js';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function defaultDateRange() {
  const to = getTodayISTString();
  const fromDate = new Date(`${to}T00:00:00.000Z`);
  fromDate.setUTCDate(fromDate.getUTCDate() - 29);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

export default function ExpiryLoss({ token }) {
  const [initialRange] = useState(defaultDateRange);
  const [dateRange, setDateRange] = useState(initialRange);
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams(appliedRange);
      const result = await api(`/reports/expiry-loss?${query}`, { token });
      setReport(result);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [appliedRange, token]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  function applyDateRange(event) {
    event.preventDefault();
    if (dateRange.from && dateRange.to && dateRange.from > dateRange.to) {
      setError(new Error('The start date must be on or before the end date.'));
      return;
    }
    setAppliedRange({ ...dateRange });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <section className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Expiry loss</h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Expired stock remaining in your inventory.
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={applyDateRange}>
          <label className="flex flex-col gap-1 font-label text-label-sm text-on-surface-variant">
            From
            <input
              aria-label="Expiry report from date"
              className="input-control py-1.5"
              type="date"
              value={dateRange.from}
              onChange={(event) => setDateRange((current) => ({
                ...current,
                from: event.target.value,
              }))}
            />
          </label>
          <label className="flex flex-col gap-1 font-label text-label-sm text-on-surface-variant">
            To
            <input
              aria-label="Expiry report to date"
              className="input-control py-1.5"
              type="date"
              value={dateRange.to}
              onChange={(event) => setDateRange((current) => ({
                ...current,
                to: event.target.value,
              }))}
            />
          </label>
          <button className="button-primary" type="submit" disabled={loading}>
            {loading ? 'Loading…' : 'Run report'}
          </button>
        </form>
      </section>

      <ErrorMessage error={error} />

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
        {loading && !report ? (
          <div className="px-4">
            <Loading label="Loading expiry loss report…" />
          </div>
        ) : report && (
          <>
            {report.priceMissing && (
              <p className="shrink-0 border-b border-warning/30 bg-warning-container px-4 py-2 font-body text-label-sm text-on-surface">
                Some expired batches have no price recorded, so the loss total is unavailable.
              </p>
            )}
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full min-w-[640px] table-fixed text-left">
                <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container-low">
                  <tr>
                    <th scope="col" className="w-[30%] px-4 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Medicine
                    </th>
                    <th scope="col" className="w-[22%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Batch
                    </th>
                    <th scope="col" className="w-[16%] px-3 py-2 text-right font-label text-[11px] uppercase text-on-surface-variant">
                      Expired qty
                    </th>
                    <th scope="col" className="w-[16%] px-3 py-2 text-right font-label text-[11px] uppercase text-on-surface-variant">
                      Price
                    </th>
                    <th scope="col" className="w-[16%] px-4 py-2 text-right font-label text-[11px] uppercase text-on-surface-variant">
                      Loss value
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container-high">
                  {report.rows.map((row) => (
                    <tr key={`${row.medicineName}-${row.batchNo}`}>
                      <td className="truncate px-4 py-2 font-label text-body-md text-on-surface">
                        {row.medicineName}
                      </td>
                      <td className="truncate px-3 py-2 font-mono text-mono-sm text-on-surface">
                        {row.batchNo}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-mono-sm tabular-nums text-on-surface">
                        {row.expiredQuantity}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-mono-sm tabular-nums text-on-surface">
                        {row.price === null ? 'Not set' : currency.format(row.price)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-mono-sm tabular-nums text-on-surface">
                        {row.lossValue === null ? '—' : currency.format(row.lossValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.rows.length === 0 && (
                <div className="px-4">
                  <EmptyState>No expired stock found in this date range.</EmptyState>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-outline-variant bg-surface-container-low px-4 py-3">
              <p className="font-label text-label-lg text-on-surface">
                Expired quantity: {report.totals.expiredQuantity}
              </p>
              <p className="font-label text-label-lg text-on-surface">
                Total loss: {report.totals.lossValue === null
                  ? 'Unavailable'
                  : currency.format(report.totals.lossValue)}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
