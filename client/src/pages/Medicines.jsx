import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import Pagination from '../components/Pagination.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import {
  formatIsoDate,
  getBatchStatus,
  isLowStock,
} from '../utils/batchStatus.js';

const PAGE_SIZE = 7;

const emptyForm = () => ({
  name: '',
  batchNo: '',
  quantity: '',
  expiryDate: '',
  reorderLevel: '10',
  supplierName: '',
  supplierPhone: '',
  supplierEmail: '',
});

function medicineForm(medicine) {
  return {
    name: medicine.name,
    batchNo: medicine.batchNo,
    quantity: String(medicine.quantity),
    expiryDate: formatIsoDate(medicine.expiryDate),
    reorderLevel: String(medicine.reorderLevel),
    supplierName: medicine.supplierName || '',
    supplierPhone: medicine.supplierPhone || '',
    supplierEmail: medicine.supplierEmail || '',
  };
}

export default function Medicines({ token }) {
  const [medicines, setMedicines] = useState([]);
  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api('/medicines', { token });
      setMedicines(result.medicines);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const enrichedMedicines = useMemo(() => (
    medicines.map((medicine) => ({
      ...medicine,
      _status: getBatchStatus(medicine),
      _isLow: isLowStock(medicine),
    }))
  ), [medicines]);

  const statusCounts = useMemo(() => ({
    all: enrichedMedicines.length,
    expired: enrichedMedicines.filter((item) => item._status.kind === 'expired').length,
    expiring: enrichedMedicines.filter((item) => item._status.kind === 'expiring').length,
    low: enrichedMedicines.filter((item) => item._isLow).length,
  }), [enrichedMedicines]);

  const visibleMedicines = useMemo(() => {
    const term = search.trim().toLowerCase();
    return enrichedMedicines.filter((medicine) => {
      const matchesSearch = !term
        || `${medicine.name} ${medicine.batchNo} ${medicine.supplierName || ''}`
          .toLowerCase()
          .includes(term);
      const matchesSupplier = !supplierFilter
        || medicine.supplierName?.trim().toLowerCase() === supplierFilter.toLowerCase();
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'expired' && medicine._status.kind === 'expired')
        || (statusFilter === 'expiring' && medicine._status.kind === 'expiring')
        || (statusFilter === 'low' && medicine._isLow);
      return matchesSearch && matchesSupplier && matchesStatus;
    });
  }, [enrichedMedicines, search, supplierFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(visibleMedicines.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedMedicines = visibleMedicines.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const suppliers = useMemo(() => (
    [...new Map(
      medicines
        .map(({ supplierName }) => supplierName?.trim())
        .filter(Boolean)
        .map((supplier) => [supplier.toLowerCase(), supplier]),
    ).values()].sort((first, second) => first.localeCompare(second))
  ), [medicines]);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function openAddModal() {
    setEditingId(null);
    setForm(emptyForm());
    setActionError(null);
    setFormOpen(true);
  }

  function closePanel() {
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm());
    setActionError(null);
  }

  function startEdit(medicine) {
    setEditingId(medicine._id);
    setForm(medicineForm(medicine));
    setFormOpen(true);
    setActionError(null);
    setNotice('');
  }

  function clearFields() {
    setForm(emptyForm());
    setActionError(null);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    setNotice('');
    const body = {
      ...form,
      quantity: Number(form.quantity),
      reorderLevel: Number(form.reorderLevel),
    };

    try {
      await api(editingId ? `/medicines/${editingId}` : '/medicines', {
        token,
        method: editingId ? 'PUT' : 'POST',
        body,
      });
      setNotice(editingId ? 'Medicine batch updated.' : 'Medicine batch added.');
      setEditingId(null);
      setForm(emptyForm());
      setFormOpen(false);
      await load();
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setSaving(false);
    }
  }

  async function remove(medicine) {
    if (!window.confirm(`Delete ${medicine.name} · batch ${medicine.batchNo}?`)) return;
    setDeletingId(medicine._id);
    setActionError(null);
    setNotice('');
    try {
      await api(`/medicines/${medicine._id}`, { token, method: 'DELETE' });
      setNotice('Medicine batch deleted.');
      await load();
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setDeletingId(null);
    }
  }

  const filterPills = [
    { id: 'all', label: `All (${statusCounts.all})`, hover: 'hover:bg-surface-container-low', ring: 'focus-visible:ring-primary' },
    { id: 'expired', label: `Expired (${statusCounts.expired})`, hover: 'hover:bg-error-container/40', ring: 'focus-visible:ring-error' },
    { id: 'expiring', label: `≤30d (${statusCounts.expiring})`, hover: 'hover:bg-warning-container/40', ring: 'focus-visible:ring-warning' },
    { id: 'low', label: `Low (${statusCounts.low})`, hover: 'hover:bg-secondary-container/40', ring: 'focus-visible:ring-secondary' },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Compact Page Header */}
      <section className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="page-title">Medicines</h1>
          <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
            Manage medicine batches, stock levels, and suppliers.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="button-secondary"
            onClick={load}
            disabled={loading}
          >
            <span className="material-symbols-outlined text-[17px] text-on-surface-variant" aria-hidden="true">
              refresh
            </span>
            <span className="hidden sm:inline">{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <button type="button" onClick={openAddModal} className="button-primary py-1.5">
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              add
            </span>
            <span>Add medicine</span>
          </button>
        </div>
      </section>

      {notice && (
        <p
          className="shrink-0 rounded-md border border-success/30 bg-success-container px-3 py-1.5 font-label text-label-sm text-on-success-container"
          role="status"
        >
          {notice}
        </p>
      )}

      {/* Single-Row Search, Supplier & Status Filter Bar */}
      <section className="flex shrink-0 flex-wrap items-center gap-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 shadow-sm">
        <label className="relative flex min-w-[200px] flex-1 items-center">
          <span className="sr-only">Search medicines or supplier</span>
          <span
            className="material-symbols-outlined pointer-events-none absolute left-2.5 text-[17px] text-on-surface-variant"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            placeholder="Search name, batch, or supplier…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            className="input-control py-1.5 pl-8"
          />
        </label>

        <label className="w-44 shrink-0">
          <span className="sr-only">Filter by supplier</span>
          <select
            className="input-control py-1.5"
            value={supplierFilter}
            onChange={(event) => {
              setSupplierFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All suppliers</option>
            {suppliers.map((supplier) => (
              <option key={supplier} value={supplier}>
                {supplier}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1.5" role="group" aria-label="Filter by stock status">
          {filterPills.map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter(pill.id);
                  setPage(1);
                }}
                className={active
                  ? `whitespace-nowrap rounded-full bg-primary px-3 py-1 font-label text-label-sm text-on-primary transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 ${pill.ring}`
                  : `whitespace-nowrap rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-on-surface transition-colors duration-state-change ${pill.hover} focus-visible:outline-none focus-visible:ring-2 ${pill.ring}`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <span className="ml-auto hidden font-mono text-mono-sm tabular-nums text-on-surface-variant xl:block">
          {visibleMedicines.length} shown
        </span>
      </section>

      {/* Inventory Stock Table */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm">
        <div className="shrink-0 px-4 pt-3 empty:hidden">
          <ErrorMessage error={error} />
          {!formOpen && <ErrorMessage error={actionError} />}
        </div>

        {loading && medicines.length === 0 ? (
          <div className="px-4">
            <Loading label="Loading medicines…" />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
            <table className="w-full table-fixed text-left">
              <thead className="border-b border-outline-variant bg-surface-container-low">
                <tr>
                  <th scope="col" className="w-[26%] px-4 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                    Medicine / Batch
                  </th>
                  <th scope="col" className="w-[13%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                    Stock / Min
                  </th>
                  <th scope="col" className="w-[13%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                    Expiry
                  </th>
                  <th scope="col" className="w-[17%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                    Status
                  </th>
                  <th scope="col" className="w-[17%] px-3 py-2 font-label text-[11px] uppercase text-on-surface-variant">
                    Supplier
                  </th>
                  <th scope="col" className="w-[14%] px-4 py-2 text-right font-label text-[11px] uppercase text-on-surface-variant">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high">
                {pagedMedicines.map((medicine) => (
                  <tr
                    key={medicine._id}
                    className="transition-colors duration-state-change hover:bg-surface-container-low"
                  >
                    <td className="px-4 py-2">
                      <p className="truncate font-label text-body-md font-bold text-on-surface">
                        {medicine.name}
                      </p>
                      <p className="truncate font-mono text-[11px] text-on-surface-variant">
                        {medicine.batchNo}
                      </p>
                    </td>
                    <td
                      className={`px-3 py-2 font-mono text-mono-sm tabular-nums ${
                        medicine._isLow ? 'text-secondary' : 'text-on-surface'
                      }`}
                    >
                      <span>{medicine.quantity}</span>{' '}
                      <span className="text-[11px] text-on-surface-variant">
                        / {medicine.reorderLevel}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-mono-sm tabular-nums text-on-surface">
                      {formatIsoDate(medicine.expiryDate)}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge variant={medicine._status.kind}>
                        {medicine._status.label}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate font-body text-[13px] text-on-surface">
                        {medicine.supplierName || '—'}
                      </p>
                      {(medicine.supplierPhone || medicine.supplierEmail) && (
                        <p className="truncate font-mono text-[11px] text-on-surface-variant">
                          {medicine.supplierPhone || medicine.supplierEmail}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          className="button-small"
                          onClick={() => startEdit(medicine)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="button-small-danger"
                          onClick={() => remove(medicine)}
                          disabled={deletingId === medicine._id}
                        >
                          {deletingId === medicine._id ? '…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {!loading && visibleMedicines.length === 0 && (
              <div className="px-4">
                <EmptyState>
                  {search || supplierFilter || statusFilter !== 'all'
                    ? 'No matching medicine batches found.'
                    : 'No medicines added yet. Click “Add medicine” to start.'}
                </EmptyState>
              </div>
            )}

            <Pagination
              page={safePage}
              totalPages={totalPages}
              totalItems={visibleMedicines.length}
              itemLabel="batches"
              onChange={setPage}
            />
          </div>
        )}
      </section>

      {/* Modal Add / Edit Medicine Batch Form (prevents page scrolling) */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/35 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="medicine-modal-title"
        >
          <section className="w-full max-w-3xl rounded-xl border border-outline-variant bg-surface-container-lowest p-5 shadow-lg">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-surface-container-high pb-3">
              <div>
                <h2 id="medicine-modal-title" className="font-headline text-headline-md text-on-surface">
                  {editingId ? 'Edit medicine batch' : 'Add medicine batch'}
                </h2>
                <p className="font-body text-label-sm text-on-surface-variant">
                  Each batch needs a unique number and a future expiry date.
                </p>
              </div>
              <button type="button" onClick={closePanel} className="button-small">
                Close
              </button>
            </div>

            <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={submit}>
              <Field
                label="Medicine name"
                name="name"
                placeholder="e.g. Amoxicillin 500mg"
                required
                value={form.name}
                onChange={updateField}
              />
              <Field
                label="Batch number"
                name="batchNo"
                mono
                placeholder="e.g. AMX-2026-09"
                required
                value={form.batchNo}
                onChange={updateField}
              />
              <Field
                label="Quantity"
                name="quantity"
                type="number"
                min="0"
                step="1"
                mono
                placeholder="0"
                required
                value={form.quantity}
                onChange={updateField}
              />
              <Field
                label="Expiry date"
                name="expiryDate"
                type="date"
                mono
                required
                value={form.expiryDate}
                onChange={updateField}
              />
              <Field
                label="Reorder level"
                name="reorderLevel"
                type="number"
                min="0"
                step="1"
                mono
                required
                value={form.reorderLevel}
                onChange={updateField}
              />
              <Field
                label="Supplier name"
                name="supplierName"
                placeholder="e.g. MedPlus Distributors"
                value={form.supplierName}
                onChange={updateField}
              />
              <Field
                label="Supplier phone"
                name="supplierPhone"
                type="tel"
                mono
                placeholder="+91 98200 11223"
                value={form.supplierPhone}
                onChange={updateField}
              />
              <Field
                label="Supplier email"
                name="supplierEmail"
                type="email"
                placeholder="orders@medplus.in"
                value={form.supplierEmail}
                onChange={updateField}
              />

              <div className="empty:hidden sm:col-span-2 lg:col-span-4">
                <ErrorMessage error={actionError} />
              </div>

              <div className="flex items-center gap-2 pt-2 sm:col-span-2 lg:col-span-4">
                <button className="button-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save medicine'}
                </button>
                <button
                  type="button"
                  className="button-secondary py-2"
                  disabled={saving}
                  onClick={editingId ? closePanel : clearFields}
                >
                  {editingId ? 'Cancel' : 'Clear fields'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
