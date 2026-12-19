import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';

export default function Sales({ token }) {
  const [medicines, setMedicines] = useState([]);
  const [medicineId, setMedicineId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api('/medicines', { token });
      setMedicines(result.medicines);
      setMedicineId((current) =>
        result.medicines.some((medicine) => medicine._id === current)
          ? current
          : result.medicines[0]?._id || '',
      );
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    setNotice('');
    try {
      const result = await api('/sales', {
        token,
        method: 'POST',
        body: { medicineId, quantity: Number(quantity) },
      });
      setNotice(`Sale recorded: ${result.sale.quantity} unit${result.sale.quantity === 1 ? '' : 's'} across ${result.sale.allocations.length} batch${result.sale.allocations.length === 1 ? '' : 'es'}.`);
      setQuantity('1');
      await load();
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setSaving(false);
    }
  }

  const selected = medicines.find((medicine) => medicine._id === medicineId);

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-leaf">Point of sale</p>
        <h1 className="page-title">Record a sale</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">Stock is deducted from the earliest-expiring eligible batches first.</p>
      </div>
      <ErrorMessage error={error} />
      <article className="surface-card max-w-2xl">
        {loading ? <Loading label="Loading medicines…" /> : medicines.length === 0 ? (
          <EmptyState>Add medicines before recording a sale.</EmptyState>
        ) : (
          <form className="space-y-5" onSubmit={submit}>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Medicine batch</span>
              <select
                className="input-control"
                required
                value={medicineId}
                onChange={(event) => setMedicineId(event.target.value)}
              >
                {medicines.map((medicine) => (
                  <option value={medicine._id} key={medicine._id}>
                    {medicine.name} · {medicine.batchNo} · {medicine.quantity} in stock · expires {medicine.expiryDate.slice(0, 10)}
                  </option>
                ))}
              </select>
            </label>
            {selected && (
              <div className="rounded-xl bg-canvas px-4 py-3 text-sm text-muted">
                Available in selected batch: <span className="font-semibold text-ink">{selected.quantity}</span>.
                The sale may use other non-expired batches of this medicine according to FEFO.
              </div>
            )}
            <label className="block max-w-xs space-y-1.5">
              <span className="text-sm font-medium text-ink">Quantity to sell</span>
              <input
                className="input-control"
                type="number"
                min="1"
                step="1"
                required
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <ErrorMessage error={actionError} />
            {notice && <p className="text-sm font-medium text-leaf" role="status">{notice}</p>}
            <button className="button-primary" type="submit" disabled={saving || !medicineId}>
              {saving ? 'Recording sale…' : 'Record sale'}
            </button>
          </form>
        )}
      </article>
      <button className="button-secondary" type="button" onClick={load} disabled={loading}>
        {loading ? 'Refreshing…' : 'Refresh stock'}
      </button>
    </section>
  );
}
