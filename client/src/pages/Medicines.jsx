import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';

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
    expiryDate: medicine.expiryDate.slice(0, 10),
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

  const visibleMedicines = useMemo(() => {
    const term = search.trim().toLowerCase();
    return medicines.filter((medicine) => {
      const matchesSearch = !term
        || `${medicine.name} ${medicine.batchNo} ${medicine.supplierName || ''}`.toLowerCase().includes(term);
      const matchesSupplier = !supplierFilter
        || medicine.supplierName?.trim().toLowerCase() === supplierFilter.toLowerCase();
      return matchesSearch && matchesSupplier;
    });
  }, [medicines, search, supplierFilter]);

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

  function startEdit(medicine) {
    setEditingId(medicine._id);
    setForm(medicineForm(medicine));
    setActionError(null);
    setNotice('');
  }

  function cancelEdit() {
    setEditingId(null);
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
      setNotice(editingId ? 'Medicine updated.' : 'Medicine added.');
      setEditingId(null);
      setForm(emptyForm());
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
      setNotice('Medicine deleted.');
      await load();
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-leaf">Inventory</p>
          <h1 className="page-title">Medicines</h1>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <label className="w-full sm:max-w-xs">
            <span className="sr-only">Search medicines or supplier</span>
            <input
              className="input-control"
              type="search"
              placeholder="Search name, batch, supplier…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="w-full sm:w-56">
            <span className="sr-only">Filter by supplier</span>
            <select
              className="input-control"
              value={supplierFilter}
              onChange={(event) => setSupplierFilter(event.target.value)}
            >
              <option value="">All suppliers</option>
              {suppliers.map((supplier) => (
                <option key={supplier} value={supplier}>{supplier}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <article className="surface-card">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-ink">{editingId ? 'Edit medicine' : 'Add medicine'}</h2>
          <p className="mt-1 text-sm text-muted">Track each batch separately.</p>
        </div>
        <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={submit}>
          <Field label="Medicine name" name="name" required value={form.name} onChange={updateField} />
          <Field label="Batch number" name="batchNo" required value={form.batchNo} onChange={updateField} />
          <Field label="Quantity" name="quantity" type="number" min="0" step="1" required value={form.quantity} onChange={updateField} />
          <Field label="Expiry date" name="expiryDate" type="date" required value={form.expiryDate} onChange={updateField} />
          <Field label="Reorder level" name="reorderLevel" type="number" min="0" step="1" required value={form.reorderLevel} onChange={updateField} />
          <Field label="Supplier" name="supplierName" value={form.supplierName} onChange={updateField} />
          <Field label="Supplier phone" name="supplierPhone" type="tel" value={form.supplierPhone} onChange={updateField} />
          <Field label="Supplier email" name="supplierEmail" type="email" value={form.supplierEmail} onChange={updateField} />
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
            <button className="button-primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add medicine'}
            </button>
            {editingId && (
              <button className="button-secondary" type="button" onClick={cancelEdit} disabled={saving}>
                Cancel
              </button>
            )}
            {notice && <span className="text-sm font-medium text-leaf" role="status">{notice}</span>}
          </div>
          <div className="sm:col-span-2 lg:col-span-4"><ErrorMessage error={actionError} /></div>
        </form>
      </article>

      <article className="surface-card overflow-hidden p-0">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="font-semibold text-ink">Stock list</h2>
          <button className="button-secondary" type="button" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="px-5"><ErrorMessage error={error} /></div>
        {loading && medicines.length === 0 ? <div className="px-5"><Loading label="Loading medicines…" /></div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-y border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-medium">Medicine / batch</th>
                  <th className="px-4 py-3 font-medium">Stock</th>
                  <th className="px-4 py-3 font-medium">Expiry</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleMedicines.map((medicine) => (
                  <tr key={medicine._id}>
                    <td className="px-5 py-4">
                      <p className="font-medium text-ink">{medicine.name}</p>
                      <p className="mt-1 text-xs text-muted">{medicine.batchNo}</p>
                    </td>
                    <td className="px-4 py-4">
                      <span className={medicine.quantity <= medicine.reorderLevel ? 'font-semibold text-amber-700' : 'text-ink'}>
                        {medicine.quantity}
                      </span>
                      <span className="ml-1 text-xs text-muted">/ min {medicine.reorderLevel}</span>
                    </td>
                    <td className="px-4 py-4 text-ink">{medicine.expiryDate.slice(0, 10)}</td>
                    <td className="px-4 py-4 text-muted">{medicine.supplierName || '—'}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button className="button-small" type="button" onClick={() => startEdit(medicine)}>Edit</button>
                        <button
                          className="button-small-danger"
                          type="button"
                          onClick={() => remove(medicine)}
                          disabled={deletingId === medicine._id}
                        >
                          {deletingId === medicine._id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && medicines.length > 0 && <div className="px-5"><Loading label="Refreshing medicines…" /></div>}
            {!loading && visibleMedicines.length === 0 && (
              <div className="px-5"><EmptyState>{search || supplierFilter ? 'No matching medicines.' : 'No medicines added yet.'}</EmptyState></div>
            )}
          </div>
        )}
      </article>
    </section>
  );
}
