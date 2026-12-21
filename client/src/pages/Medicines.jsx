import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { EmptyState, ErrorMessage } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import Pagination from '../components/Pagination.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { friendlyMessage } from '../utils/errors.js';
import { fieldErrorsFromApi, isBlank, isWholeNumber, useFormErrors } from '../utils/forms.js';
import {
  expiryCountdown,
  formatDate,
  formatIsoDate,
  getBatchStatus,
  getTodayISTString,
  isLowStock,
} from '../utils/batchStatus.js';

const PAGE_SIZE = 7;
const STATUS_FILTERS = ['expired', 'expiring', 'low'];

function readUrlFilters() {
  const params = new URLSearchParams(window.location.search);
  const filter = params.get('filter');
  return {
    q: params.get('q') || '',
    filter: STATUS_FILTERS.includes(filter) ? filter : 'all',
    supplier: params.get('supplier') || '',
  };
}

function validateMedicine(values) {
  const found = {};
  if (isBlank(values.name)) found.name = 'Enter the medicine name.';
  if (isBlank(values.batchNo)) found.batchNo = 'Enter the batch number.';
  if (isBlank(values.quantity)) found.quantity = 'Enter the quantity in stock.';
  else if (!isWholeNumber(values.quantity)) found.quantity = 'Quantity must be a whole number, 0 or more.';
  if (!isBlank(values.price) && !(Number(values.price) >= 0)) found.price = 'Price must be 0 or more.';
  if (isBlank(values.expiryDate)) found.expiryDate = 'Choose the expiry date.';
  else if (values.expiryDate < getTodayISTString()) found.expiryDate = 'Expiry date cannot be in the past.';
  if (isBlank(values.reorderLevel)) found.reorderLevel = 'Enter the reorder level.';
  else if (!isWholeNumber(values.reorderLevel)) found.reorderLevel = 'Reorder level must be a whole number, 0 or more.';
  if (!isBlank(values.supplierEmail) && !/^\S+@\S+\.\S+$/.test(values.supplierEmail.trim())) {
    found.supplierEmail = 'Enter a valid email address, like orders@example.com.';
  }
  return found;
}

const emptyForm = () => ({
  name: '',
  batchNo: '',
  quantity: '',
  price: '0',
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
    price: String(medicine.price ?? 0),
    expiryDate: formatIsoDate(medicine.expiryDate),
    reorderLevel: String(medicine.reorderLevel),
    supplierName: medicine.supplierName || '',
    supplierPhone: medicine.supplierPhone || '',
    supplierEmail: medicine.supplierEmail || '',
  };
}

export default function Medicines({ token }) {
  const [medicines, setMedicines] = useState([]);
  const [initialFilters] = useState(readUrlFilters);
  const [search, setSearch] = useState(initialFilters.q);
  const [supplierFilter, setSupplierFilter] = useState(initialFilters.supplier);
  const [statusFilter, setStatusFilter] = useState(initialFilters.filter);
  const { errors, setErrors, validateAll, checkField, clearErrors } = useFormErrors(validateMedicine);
  const formDialogRef = useRef(null);
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const [batchSuggestionLoading, setBatchSuggestionLoading] = useState(false);
  const [batchSuggestionError, setBatchSuggestionError] = useState('');
  const [suggestedBatchNo, setSuggestedBatchNo] = useState('');
  const lastSuggestedBatchRef = useRef('');
  const selectedSuggestionNameRef = useRef('');
  const suggestionInputFocusedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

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

  useEffect(() => {
    const query = form.name.trim();
    if (selectedSuggestionNameRef.current === query) {
      selectedSuggestionNameRef.current = '';
      setSuggestions([]);
      setSuggestionsLoading(false);
      setSuggestionsError('');
      return undefined;
    }
    selectedSuggestionNameRef.current = '';
    if (!formOpen || editingId || query.length < 2) {
      setSuggestions([]);
      setSuggestionsOpen(false);
      setSuggestionsLoading(false);
      setSuggestionsError('');
      return undefined;
    }

    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      setSuggestionsLoading(true);
      setSuggestionsError('');
      try {
        const result = await api(
          `/medicines/suggest?q=${encodeURIComponent(query)}`,
          { token, signal: controller.signal },
        );
        setSuggestions(result.suggestions);
        if (suggestionInputFocusedRef.current) setSuggestionsOpen(true);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setSuggestionsError(requestError.message);
        }
      } finally {
        if (!controller.signal.aborted) setSuggestionsLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [editingId, form.name, formOpen, token]);

  useEffect(() => {
    const name = form.name.trim();
    const year = form.expiryDate.slice(0, 4);
    if (!formOpen || editingId || !name || !/^\d{4}$/.test(year)) {
      const previousSuggestion = lastSuggestedBatchRef.current;
      setForm((current) => (
        current.batchNo === previousSuggestion
          ? { ...current, batchNo: '' }
          : current
      ));
      setSuggestedBatchNo('');
      setBatchSuggestionLoading(false);
      setBatchSuggestionError('');
      return undefined;
    }

    const controller = new AbortController();
    const previousSuggestion = lastSuggestedBatchRef.current;
    setForm((current) => (
      current.batchNo === previousSuggestion
        ? { ...current, batchNo: '' }
        : current
    ));
    setSuggestedBatchNo('');
    const timeout = setTimeout(async () => {
      setBatchSuggestionLoading(true);
      setBatchSuggestionError('');
      try {
        const result = await api(
          `/medicines/next-batch?name=${encodeURIComponent(name)}&year=${year}`,
          { token, signal: controller.signal },
        );
        const nextBatchNo = result.batchNo;
        setForm((current) => (
          !current.batchNo || current.batchNo === previousSuggestion
            ? { ...current, batchNo: nextBatchNo }
            : current
        ));
        lastSuggestedBatchRef.current = nextBatchNo;
        setSuggestedBatchNo(nextBatchNo);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setBatchSuggestionError(requestError.message);
        }
      } finally {
        if (!controller.signal.aborted) setBatchSuggestionLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [editingId, form.expiryDate, form.name, formOpen, token]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const entries = [['q', search.trim()], ['filter', statusFilter === 'all' ? '' : statusFilter], ['supplier', supplierFilter]];
    for (const [key, value] of entries) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  }, [search, statusFilter, supplierFilter]);

  useEffect(() => {
    if (!formOpen) return undefined;
    const trigger = document.activeElement;
    formDialogRef.current?.querySelector('input:not([type=hidden])')?.focus();
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault();
        closePanel();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (trigger instanceof HTMLElement && document.contains(trigger)) trigger.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, saving]);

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
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    if (errors[name]) checkField(name, { ...form, [name]: value });
  }

  function openAddModal() {
    setEditingId(null);
    setForm(emptyForm());
    setSuggestions([]);
    setSuggestionsError('');
    setBatchSuggestionError('');
    setSuggestedBatchNo('');
    lastSuggestedBatchRef.current = '';
    setActionError(null);
    clearErrors();
    setFormOpen(true);
  }

  function closePanel() {
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm());
    setSuggestions([]);
    setSuggestionsError('');
    setBatchSuggestionError('');
    setSuggestedBatchNo('');
    lastSuggestedBatchRef.current = '';
    setActionError(null);
    clearErrors();
  }

  function startEdit(medicine) {
    lastSuggestedBatchRef.current = '';
    setSuggestedBatchNo('');
    setEditingId(medicine._id);
    setForm(medicineForm(medicine));
    setFormOpen(true);
    setActionError(null);
  }

  function clearFields() {
    setForm(emptyForm());
    setSuggestions([]);
    setSuggestionsError('');
    setBatchSuggestionError('');
    setSuggestedBatchNo('');
    lastSuggestedBatchRef.current = '';
    setActionError(null);
  }

  function chooseSuggestion(suggestion) {
    selectedSuggestionNameRef.current = suggestion.name.trim();
    setForm((current) => ({
      ...current,
      name: suggestion.name,
      supplierName: suggestion.supplierName || '',
      supplierPhone: suggestion.supplierPhone || '',
      supplierEmail: suggestion.supplierEmail || '',
      reorderLevel: String(suggestion.reorderLevel ?? 10),
    }));
    setSuggestions([]);
    setSuggestionsOpen(false);
    setSuggestionsError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (!validateAll(form, event.currentTarget)) return;
    setSaving(true);
    setActionError(null);
    const body = {
      ...form,
      quantity: Number(form.quantity),
      price: Number(form.price),
      reorderLevel: Number(form.reorderLevel),
    };

    try {
      await api(editingId ? `/medicines/${editingId}` : '/medicines', {
        token,
        method: editingId ? 'PUT' : 'POST',
        body,
      });
      toast.success(editingId ? 'Medicine batch updated.' : 'Medicine batch added.');
      setEditingId(null);
      setForm(emptyForm());
      setSuggestions([]);
      setSuggestedBatchNo('');
      lastSuggestedBatchRef.current = '';
      setFormOpen(false);
      await load();
    } catch (requestError) {
      setActionError(requestError);
      setErrors({
        ...fieldErrorsFromApi(requestError),
        ...(requestError.code === 'DUPLICATE_BATCH' ? { batchNo: friendlyMessage(requestError) } : {}),
        ...(requestError.code === 'PAST_EXPIRY_DATE' ? { expiryDate: friendlyMessage(requestError) } : {}),
      });
      toast.error(friendlyMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function remove(medicine) {
    setDeletingId(medicine._id);
    setActionError(null);
    try {
      await api(`/medicines/${medicine._id}`, { token, method: 'DELETE' });
      setConfirmDelete(null);
      toast.success(`Deleted ${medicine.name} (batch ${medicine.batchNo}).`);
      await load();
    } catch (requestError) {
      setConfirmDelete(null);
      toast.error(friendlyMessage(requestError));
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
            aria-label="Refresh medicines"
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
          {!formOpen && actionError && <ErrorMessage error={actionError} quiet />}
        </div>

        {loading && medicines.length === 0 ? (
          <div className="px-4">
            <SkeletonRows rows={7} label="Loading medicines…" />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
            <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[820px] table-fixed text-left">
              <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container-low">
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
                      {formatDate(medicine.expiryDate)}
                      <p className="font-body text-[11px] text-on-surface-variant">
                        {expiryCountdown(medicine.expiryDate)}
                      </p>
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
                          onClick={() => setConfirmDelete(medicine)}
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
            </div>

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
          ref={formDialogRef}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-on-surface/35 p-4 backdrop-blur-[1px]"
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
              <button type="button" onClick={closePanel} className="button-small" disabled={saving}>
                Close
              </button>
            </div>

            <form className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={submit} noValidate>
              {editingId ? (
                <Field
                  label="Medicine name"
                  name="name"
                  placeholder="e.g. Amoxicillin 500mg"
                  required
                  value={form.name}
                  onChange={updateField}
                  error={errors.name}
                  onBlur={() => checkField('name', form)}
                />
              ) : (
                <div className="relative flex flex-col gap-1.5 sm:col-span-2 lg:col-span-2">
                  <label htmlFor="medicine-name" className="font-label text-label-lg text-on-surface">
                    Medicine name
                  </label>
                  <input
                    id="medicine-name"
                    className="input-control"
                    name="name"
                    placeholder="e.g. Amoxicillin 500mg"
                    autoComplete="off"
                    required
                    value={form.name}
                    aria-invalid={errors.name ? 'true' : undefined}
                    aria-describedby={errors.name ? 'medicine-name-error' : undefined}
                    aria-autocomplete="list"
                    aria-expanded={suggestionsOpen}
                    aria-controls="medicine-name-suggestions"
                    onChange={(event) => {
                      updateField(event);
                      setSuggestionsOpen(event.target.value.trim().length >= 2);
                    }}
                    onFocus={() => {
                      suggestionInputFocusedRef.current = true;
                      if (form.name.trim().length >= 2) setSuggestionsOpen(true);
                    }}
                    onBlur={() => {
                      suggestionInputFocusedRef.current = false;
                      setSuggestionsOpen(false);
                      checkField('name', form);
                    }}
                  />
                  {errors.name ? (
                    <span id="medicine-name-error" className="font-body text-label-sm text-error">{errors.name}</span>
                  ) : (
                    <span className="font-body text-label-sm text-on-surface-variant">
                      Type at least 2 characters to search your saved medicine names.
                    </span>
                  )}
                  {suggestionsOpen && (
                    <div
                      id="medicine-name-suggestions"
                      role="listbox"
                      className="absolute inset-x-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-lowest p-1 shadow-lg"
                    >
                      {suggestions.map((suggestion) => (
                        <button
                          key={suggestion.name.toLowerCase()}
                          type="button"
                          role="option"
                          aria-selected="false"
                          className="w-full rounded px-2.5 py-2 text-left font-body text-body-md text-on-surface hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => chooseSuggestion(suggestion)}
                        >
                          <span className="block">{suggestion.name}</span>
                          {suggestion.supplierName && (
                            <span className="block text-label-sm text-on-surface-variant">
                              {suggestion.supplierName}
                            </span>
                          )}
                        </button>
                      ))}
                      {suggestionsLoading && (
                        <p className="px-2.5 py-2 text-label-sm text-on-surface-variant" role="status">
                          Finding medicine names…
                        </p>
                      )}
                      {!suggestionsLoading && !suggestionsError && suggestions.length === 0 && (
                        <p className="px-2.5 py-2 text-label-sm text-on-surface-variant">
                          No matching medicine names.
                        </p>
                      )}
                    </div>
                  )}
                  {suggestionsError && (
                    <p className="font-body text-label-sm text-error" role="alert">
                      Could not load suggestions: {suggestionsError}. You can enter the name manually.
                    </p>
                  )}
                </div>
              )}
              <Field
                label="Batch number"
                name="batchNo"
                mono
                placeholder="e.g. AMX-2026-09"
                required
                value={form.batchNo}
                onChange={updateField}
                error={errors.batchNo}
                onBlur={() => checkField('batchNo', form)}
                hint={form.batchNo === suggestedBatchNo && suggestedBatchNo
                  ? 'Suggested, you can change it.'
                  : undefined}
              />
              {batchSuggestionLoading && (
                <p className="font-body text-label-sm text-on-surface-variant sm:col-span-2 lg:col-span-4" role="status">
                  Finding a batch number…
                </p>
              )}
              {batchSuggestionError && (
                <p className="font-body text-label-sm text-error sm:col-span-2 lg:col-span-4" role="alert">
                  Could not suggest a batch number: {batchSuggestionError}. You can enter one manually.
                </p>
              )}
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
                error={errors.quantity}
                onBlur={() => checkField('quantity', form)}
              />
              <Field
                label="Price per unit"
                name="price"
                type="number"
                min="0"
                step="0.01"
                mono
                placeholder="0"
                value={form.price}
                onChange={updateField}
                error={errors.price}
                onBlur={() => checkField('price', form)}
              />
              <Field
                label="Expiry date"
                name="expiryDate"
                type="date"
                mono
                required
                value={form.expiryDate}
                onChange={updateField}
                error={errors.expiryDate}
                onBlur={() => checkField('expiryDate', form)}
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
                error={errors.reorderLevel}
                onBlur={() => checkField('reorderLevel', form)}
              />
              <Field
                label="Supplier name"
                name="supplierName"
                placeholder="e.g. MedPlus Distributors"
                className="sm:col-span-2 lg:col-span-2"
                value={form.supplierName}
                onChange={updateField}
                error={errors.supplierName}
                onBlur={() => checkField('supplierName', form)}
              />
              <Field
                label="Supplier phone"
                name="supplierPhone"
                type="tel"
                mono
                placeholder="+91 98200 11223"
                value={form.supplierPhone}
                onChange={updateField}
                error={errors.supplierPhone}
                onBlur={() => checkField('supplierPhone', form)}
              />
              <Field
                label="Supplier email"
                name="supplierEmail"
                type="email"
                placeholder="orders@medplus.in"
                value={form.supplierEmail}
                onChange={updateField}
                error={errors.supplierEmail}
                onBlur={() => checkField('supplierEmail', form)}
              />

              <div className="empty:hidden sm:col-span-2 lg:col-span-4">
                <ErrorMessage error={actionError} quiet />
              </div>

              <div className="flex items-center gap-2 pt-2 sm:col-span-2 lg:col-span-4">
                <button className="button-primary" type="submit" disabled={saving}>
                  {saving && <Spinner />}
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add medicine'}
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

      {confirmDelete && (
        <ConfirmDialog
          title="Delete this medicine batch?"
          message={`Delete ${confirmDelete.name} (batch ${confirmDelete.batchNo}) from your stock? This cannot be undone.`}
          confirmLabel="Delete batch"
          busyLabel="Deleting…"
          danger
          busy={deletingId === confirmDelete._id}
          onConfirm={() => remove(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
