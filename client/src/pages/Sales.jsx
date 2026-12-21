import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, apiBlob } from '../api/client.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import Pagination from '../components/Pagination.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { friendlyMessage } from '../utils/errors.js';
import { fieldErrorsFromApi, isBlank, isWholeNumber, useFormErrors } from '../utils/forms.js';
import {
  expiryCountdown,
  formatDate,
  formatIstShortTime,
  formatIstTimestamp,
  getBatchStatus,
  getTodayISTString,
} from '../utils/batchStatus.js';

const HISTORY_PAGE_SIZE = 7;

function validateSale(values) {
  const found = {};
  if (!values.medicineId) found.medicineId = 'Choose a medicine batch.';
  if (isBlank(values.quantity) || !isWholeNumber(values.quantity) || Number(values.quantity) < 1) {
    found.quantity = 'Enter a whole number of 1 or more.';
  }
  if (isBlank(values.soldBy)) found.soldBy = 'Enter who made this sale.';
  return found;
}

export default function Sales({ token, initialMedicineId = '' }) {
  const { errors, setErrors, validateAll, checkField } = useFormErrors(validateSale);
  const [medicines, setMedicines] = useState([]);
  const [sales, setSales] = useState([]);
  const [medicineId, setMedicineId] = useState(initialMedicineId);
  const [quantity, setQuantity] = useState('1');
  const [soldBy, setSoldBy] = useState('Owner');
  const [activeTab, setActiveTab] = useState('record');
  const [historyPage, setHistoryPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const [returningId, setReturningId] = useState(null);
  const [confirmReturn, setConfirmReturn] = useState(null);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const [exportLoading, setExportLoading] = useState(false);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api('/medicines', { token });
      setMedicines(result.medicines);
      setMedicineId((current) => {
        if (initialMedicineId && result.medicines.some((m) => m._id === initialMedicineId)) {
          return initialMedicineId;
        }
        return result.medicines.some((m) => m._id === current)
          ? current
          : result.medicines[0]?._id || '';
      });
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [token, initialMedicineId]);

  useEffect(() => {
    load();
  }, [load]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await api('/sales', { token });
      setSales(result.sales);
    } catch (requestError) {
      setHistoryError(requestError);
    } finally {
      setHistoryLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const selected = medicines.find((medicine) => medicine._id === medicineId);
  const selectedStatus = selected ? getBatchStatus(selected) : null;

  const eligibleTotal = useMemo(() => {
    if (!selected) return 0;
    return medicines
      .filter((m) => m.name === selected.name && getBatchStatus(m).kind !== 'expired')
      .reduce((total, m) => total + m.quantity, 0);
  }, [medicines, selected]);

  const qtyNumber = Number(quantity || 0);
  const isExpiredSelected = selectedStatus?.kind === 'expired';
  const exceedsEligible = Boolean(selected && !isExpiredSelected && qtyNumber > eligibleTotal);
  const saleBlocked = isExpiredSelected || exceedsEligible;

  const historyTotalPages = Math.max(1, Math.ceil(sales.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);
  const visibleSales = sales.slice(
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE,
  );

  async function submit(event) {
    event.preventDefault();
    if (saleBlocked) return;
    if (!validateAll({ medicineId, quantity, soldBy }, event.currentTarget)) return;
    setSaving(true);
    setActionError(null);
    try {
      const result = await api('/sales', {
        token,
        method: 'POST',
        body: { medicineId, quantity: Number(quantity), soldBy: soldBy.trim() },
      });
      toast.success(
        `Sale recorded: ${result.sale.quantity} unit${result.sale.quantity === 1 ? '' : 's'} across ${result.sale.allocations.length} batch${result.sale.allocations.length === 1 ? '' : 'es'}.`,
      );
      setQuantity('1');
      await load();
      await loadHistory();
    } catch (requestError) {
      setActionError(requestError);
      setErrors(fieldErrorsFromApi(requestError));
      toast.error(friendlyMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function restoreStock(sale) {
    setReturningId(sale._id);
    setHistoryError(null);
    try {
      await api(`/sales/${sale._id}/return`, { token, method: 'POST' });
      setConfirmReturn(null);
      toast.success(`Sale returned. Stock restored for ${sale.medicineName || 'this sale'}.`);
      await Promise.all([load(), loadHistory()]);
    } catch (requestError) {
      setConfirmReturn(null);
      toast.error(friendlyMessage(requestError));
    } finally {
      setReturningId(null);
    }
  }

  async function downloadCsv() {
    setExportLoading(true);
    setExportError(null);
    try {
      const query = new URLSearchParams();
      if (exportFrom) query.set('from', exportFrom);
      if (exportTo) query.set('to', exportTo);
      const queryString = query.toString();
      const blob = await apiBlob(
        `/sales/export.csv${queryString ? `?${queryString}` : ''}`,
        { token },
      );
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'sales.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    } catch (requestError) {
      setExportError(requestError);
    } finally {
      setExportLoading(false);
    }
  }

  const latestSale = sales[0] || null;
  const latestBatchSummary = latestSale?.batchDetails
    ?.map(({ batchNo }) => batchNo)
    .join(', ');

  const previewBadgeLabel = selectedStatus
    ? selectedStatus.kind === 'expiring'
      ? `${selectedStatus.label} · Sell first`
      : selectedStatus.label
    : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Compact Page Header */}
      <section className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="page-title">Sales</h1>
          <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
            Record sales using earliest-expiring stock first.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2" role="tablist" aria-label="Sales sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'record'}
            onClick={() => setActiveTab('record')}
            className={activeTab === 'record'
              ? 'rounded-md bg-primary px-3.5 py-1.5 font-label text-label-lg text-on-primary transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
              : 'rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 font-label text-label-lg text-on-surface transition-colors duration-state-change hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
          >
            Record sale
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={activeTab === 'history'
              ? 'rounded-md bg-primary px-3.5 py-1.5 font-label text-label-lg text-on-primary transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
              : 'rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 font-label text-label-lg text-on-surface transition-colors duration-state-change hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
          >
            Sale history ({sales.length})
          </button>
        </div>
      </section>

      {activeTab === 'record' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3 overflow-hidden lg:grid-cols-12">
          {/* Counter Checkout Card (7 cols) */}
          <section className="flex min-h-0 flex-col rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-sm lg:col-span-7">
            <h2 className="font-headline text-[18px] font-semibold text-on-surface">
              Counter checkout
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Check stock and expiry before confirming.
            </p>

            <div className="mt-2 empty:hidden">
              <ErrorMessage error={error} />
            </div>

            {loading ? (
              <Loading label="Loading medicines…" />
            ) : medicines.length === 0 ? (
              <EmptyState>Add medicines before recording a sale.</EmptyState>
            ) : (
              <form className="mt-4 flex min-h-0 flex-1 flex-col gap-3.5" onSubmit={submit} noValidate>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-lg text-on-surface">Medicine batch</span>
                  <select
                    className={`input-control ${errors.medicineId ? 'border-error' : ''}`}
                    name="medicineId"
                    aria-invalid={errors.medicineId ? 'true' : undefined}
                    value={medicineId}
                    onChange={(event) => {
                      setMedicineId(event.target.value);
                      setActionError(null);
                      if (errors.medicineId) checkField('medicineId', { medicineId: event.target.value, quantity, soldBy });
                    }}
                  >
                    {medicines.map((medicine) => {
                      const status = getBatchStatus(medicine);
                      const expText = status.kind === 'expired'
                        ? `EXPIRED ${formatDate(medicine.expiryDate)} (${expiryCountdown(medicine.expiryDate)})`
                        : `expires ${formatDate(medicine.expiryDate)} (${expiryCountdown(medicine.expiryDate)})`;
                      return (
                        <option value={medicine._id} key={medicine._id}>
                          {medicine.name} · {medicine.batchNo} · {medicine.quantity} in stock · {expText}
                        </option>
                      );
                    })}
                  </select>
                  {errors.medicineId && (
                    <span className="font-body text-label-sm text-error">{errors.medicineId}</span>
                  )}
                </label>

                {selected && selectedStatus && (
                  <div className="rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-label text-[11px] uppercase text-on-surface-variant">
                        Batch details
                      </span>
                      <StatusBadge variant={selectedStatus.kind} icon={null}>
                        {previewBadgeLabel}
                      </StatusBadge>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-4">
                      <div>
                        <p className="font-body text-label-sm text-on-surface-variant">
                          Available stock
                        </p>
                        <p className="font-mono text-title-md tabular-nums text-on-surface">
                          {selected.quantity} units
                        </p>
                      </div>
                      <div>
                        <p className="font-body text-label-sm text-on-surface-variant">
                          Expiry date
                        </p>
                        <p className="font-mono text-title-md tabular-nums text-on-surface">
                          {formatDate(selected.expiryDate)}
                        </p>
                        <p className="font-body text-label-sm text-on-surface-variant">
                          {expiryCountdown(selected.expiryDate)}
                        </p>
                      </div>
                    </div>
                    {!isExpiredSelected && qtyNumber > selected.quantity && !exceedsEligible && (
                      <p className="mt-2 border-t border-outline-variant/60 pt-2 font-body text-label-sm text-on-surface-variant">
                        FEFO will allocate across other non-expired batches ({eligibleTotal} units total eligible).
                      </p>
                    )}
                  </div>
                )}

                {saleBlocked && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-error bg-error-container px-3.5 py-2.5 text-on-error-container"
                  >
                    <span className="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">
                      block
                    </span>
                    <div className="text-body-md">
                      <p className="font-label text-label-sm">Sale blocked</p>
                      <p className="font-body text-[13px]">
                        {isExpiredSelected
                          ? `This batch expired ${Math.abs(selectedStatus.daysLeft)} day${Math.abs(selectedStatus.daysLeft) === 1 ? '' : 's'} ago and cannot be sold.`
                          : `Requested quantity (${qtyNumber}) exceeds available non-expired stock (${eligibleTotal} units).`}
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-lg text-on-surface">
                      Quantity to sell
                    </span>
                    <input
                      className={`input-control-mono tabular-nums ${errors.quantity ? 'border-error' : ''}`}
                      name="quantity"
                      type="number"
                      min="1"
                      step="1"
                      aria-invalid={errors.quantity ? 'true' : undefined}
                      value={quantity}
                      onChange={(event) => {
                        setQuantity(event.target.value);
                        if (errors.quantity) checkField('quantity', { medicineId, quantity: event.target.value, soldBy });
                      }}
                      onBlur={() => checkField('quantity', { medicineId, quantity, soldBy })}
                    />
                    {errors.quantity && (
                      <span className="font-body text-label-sm text-error">{errors.quantity}</span>
                    )}
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-lg text-on-surface">Sold by</span>
                    <input
                      className={`input-control ${errors.soldBy ? 'border-error' : ''}`}
                      name="soldBy"
                      type="text"
                      maxLength="100"
                      aria-invalid={errors.soldBy ? 'true' : undefined}
                      value={soldBy}
                      onChange={(event) => {
                        setSoldBy(event.target.value);
                        if (errors.soldBy) checkField('soldBy', { medicineId, quantity, soldBy: event.target.value });
                      }}
                      onBlur={() => checkField('soldBy', { medicineId, quantity, soldBy })}
                    />
                    {errors.soldBy && (
                      <span className="font-body text-label-sm text-error">{errors.soldBy}</span>
                    )}
                  </label>
                </div>

                <ErrorMessage error={actionError} quiet />

                <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    className="button-primary px-4"
                    type="submit"
                    disabled={saving || !medicineId || saleBlocked}
                  >
                    {saving ? <Spinner /> : (
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        check_circle
                      </span>
                    )}
                    <span>{saving ? 'Recording sale…' : 'Confirm & record sale'}</span>
                  </button>
                  <button
                    className="button-secondary py-2"
                    type="button"
                    onClick={load}
                    disabled={loading}
                  >
                    <span className="material-symbols-outlined text-[17px] text-on-surface-variant" aria-hidden="true">
                      refresh
                    </span>
                    <span>{loading ? 'Refreshing…' : 'Refresh stock'}</span>
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* FEFO Allocation Guide Rail (5 cols) */}
          <aside className="flex min-h-0 flex-col justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-sm lg:col-span-5">
            <div>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                  verified_user
                </span>
                <h2 className="font-headline text-[18px] font-semibold text-on-surface">
                  Sale rules
                </h2>
              </div>
              <ul className="mt-3.5 flex flex-col gap-3 font-body text-body-md text-on-surface-variant">
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 text-[18px] text-success" aria-hidden="true">
                    check_circle
                  </span>
                  <span>Earliest-expiring stock is sold first.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 text-[18px] text-error" aria-hidden="true">
                    block
                  </span>
                  <span>Expired batches and short stock are blocked.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 text-[18px] text-primary" aria-hidden="true">
                    assignment_return
                  </span>
                  <span>Each sale can be returned once to restore stock.</span>
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-outline-variant bg-surface-container-low p-3.5">
              <p className="font-label text-[11px] uppercase text-on-surface-variant">
                Latest sale
              </p>
              {latestSale ? (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-label text-label-lg text-on-surface">
                      {latestSale.medicineName || 'Medicine record unavailable'}
                    </p>
                    <p className="truncate font-mono text-mono-sm text-on-surface-variant">
                      {latestBatchSummary ? `${latestBatchSummary} · ` : ''}
                      {latestSale.quantity} unit{latestSale.quantity === 1 ? '' : 's'} · {formatIstShortTime(latestSale.soldAt)}
                    </p>
                  </div>
                  <StatusBadge
                    variant={latestSale.status === 'returned' ? 'neutral' : 'healthy'}
                    icon={null}
                  >
                    {latestSale.status === 'returned' ? 'Returned' : 'Completed'}
                  </StatusBadge>
                </div>
              ) : (
                <p className="mt-1.5 font-body text-body-md text-on-surface-variant">
                  No sales recorded yet.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}

      {activeTab === 'history' && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-surface-container-high px-4 py-2.5">
            <div className="flex flex-wrap items-baseline gap-x-2.5">
              <h2 className="font-headline text-[16px] font-semibold text-on-surface">
                Sale history
              </h2>
              <p className="font-body text-label-sm text-on-surface-variant">
                Newest first. Returns restore stock once per sale.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 font-label text-label-sm text-on-surface-variant">
                From
                <input
                  aria-label="Sales export from date"
                  className="input-control py-1.5"
                  type="date"
                  value={exportFrom}
                  onChange={(event) => setExportFrom(event.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 font-label text-label-sm text-on-surface-variant">
                To
                <input
                  aria-label="Sales export to date"
                  className="input-control py-1.5"
                  type="date"
                  value={exportTo}
                  onChange={(event) => setExportTo(event.target.value)}
                />
              </label>
              <button
                className="button-primary"
                type="button"
                onClick={downloadCsv}
                disabled={exportLoading}
              >
                {exportLoading ? 'Preparing CSV…' : 'Download CSV'}
              </button>
              <button
                className="button-secondary"
                type="button"
                onClick={loadHistory}
                disabled={historyLoading}
              >
                <span className="material-symbols-outlined text-[17px] text-on-surface-variant" aria-hidden="true">
                  refresh
                </span>
                <span>{historyLoading ? 'Refreshing…' : 'Refresh'}</span>
              </button>
            </div>
          </div>
          <div className="shrink-0 px-4 pt-3 empty:hidden">
            <ErrorMessage error={historyError} />
            <ErrorMessage error={exportError} />
          </div>

          {historyLoading && sales.length === 0 ? (
            <div className="px-4">
              <SkeletonRows rows={6} label="Loading sale history…" />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
              <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full min-w-[720px] table-fixed text-left">
                <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container-low">
                  <tr>
                    <th scope="col" className="w-[18%] px-4 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      When
                    </th>
                    <th scope="col" className="w-[30%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Medicine / Batch
                    </th>
                    <th scope="col" className="w-[10%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Qty
                    </th>
                    <th scope="col" className="w-[12%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Sold by
                    </th>
                    <th scope="col" className="w-[14%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                      Status
                    </th>
                    <th scope="col" className="w-[16%] px-4 py-2 text-right font-label text-[11px] uppercase text-on-surface-variant">
                      Return
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container-high">
                  {visibleSales.map((sale) => {
                    const returned = sale.status === 'returned';
                    return (
                      <tr key={sale._id} className="hover:bg-surface-container-low">
                        <td className="px-4 py-2 font-mono text-mono-sm tabular-nums text-on-surface">
                          {formatIstTimestamp(sale.soldAt)}
                        </td>
                        <td className="px-3 py-2">
                          <p className="truncate font-label text-body-md font-bold text-on-surface">
                            {sale.medicineName || 'Medicine record unavailable'}
                          </p>
                          <p className="truncate font-mono text-[11px] text-on-surface-variant">
                            {sale.batchDetails
                              ?.map(({ batchNo, quantity: batchQuantity }) => `${batchNo} (${batchQuantity})`)
                              .join(', ') || 'Batch details unavailable'}
                          </p>
                        </td>
                        <td className="px-3 py-2 font-mono text-mono-sm tabular-nums text-on-surface">
                          {sale.quantity}
                        </td>
                        <td className="truncate px-3 py-2 font-body text-[13px] text-on-surface">
                          {sale.soldBy}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge variant={returned ? 'neutral' : 'healthy'} icon={null}>
                            {returned ? 'Returned' : 'Completed'}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-2 text-right">
                          {returned ? (
                            <span className="font-body text-label-sm text-on-surface-variant">
                              Restored
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="button-small"
                              disabled={returningId === sale._id}
                              onClick={() => setConfirmReturn(sale)}
                            >
                              {returningId === sale._id ? '…' : 'Restore stock'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              {!historyLoading && sales.length === 0 && (
                <div className="px-4">
                  <EmptyState>No sales recorded yet.</EmptyState>
                </div>
              )}

              <Pagination
                page={safeHistoryPage}
                totalPages={historyTotalPages}
                totalItems={sales.length}
                itemLabel="sales"
                onChange={setHistoryPage}
              />
            </div>
          )}
        </section>
      )}

      {confirmReturn && (
        <ConfirmDialog
          title="Return this sale?"
          message={`Return ${confirmReturn.quantity} unit${confirmReturn.quantity === 1 ? '' : 's'} of ${confirmReturn.medicineName || 'this sale'} and put them back in stock? A sale can only be returned once.`}
          confirmLabel="Return sale"
          busyLabel="Returning…"
          danger
          busy={returningId === confirmReturn._id}
          onConfirm={() => restoreStock(confirmReturn)}
          onCancel={() => setConfirmReturn(null)}
        />
      )}
    </div>
  );
}
