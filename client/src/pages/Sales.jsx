import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';

export default function Sales({ token }) {
  const [medicines, setMedicines] = useState([]);
  const [sales, setSales] = useState([]);
  const [medicineId, setMedicineId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [soldBy, setSoldBy] = useState('Owner');
  const [activeTab, setActiveTab] = useState('record');
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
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

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    setNotice('');
    try {
      const result = await api('/sales', {
        token,
        method: 'POST',
        body: { medicineId, quantity: Number(quantity), soldBy: soldBy.trim() },
      });
      setNotice(`Sale recorded: ${result.sale.quantity} unit${result.sale.quantity === 1 ? '' : 's'} across ${result.sale.allocations.length} batch${result.sale.allocations.length === 1 ? '' : 'es'}.`);
      setQuantity('1');
      await load();
      await loadHistory();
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
        <h1 className="page-title">Sales</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">Stock is deducted from the earliest-expiring eligible batches first.</p>
      </div>
      <div className="flex gap-2" role="tablist" aria-label="Sales sections">
        <button
          className={activeTab === 'record' ? 'button-primary' : 'button-secondary'}
          type="button"
          role="tab"
          aria-selected={activeTab === 'record'}
          onClick={() => setActiveTab('record')}
        >
          Record sale
        </button>
        <button
          className={activeTab === 'history' ? 'button-primary' : 'button-secondary'}
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          onClick={() => setActiveTab('history')}
        >
          Sale history
        </button>
      </div>
      {activeTab === 'record' && (
        <>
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
              <span className="text-sm font-medium text-ink">Sold by</span>
              <input
                className="input-control"
                type="text"
                maxLength="100"
                required
                value={soldBy}
                onChange={(event) => setSoldBy(event.target.value)}
              />
            </label>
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
        </>
      )}
      {activeTab === 'history' && (
        <article className="surface-card overflow-hidden p-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <div>
              <h2 className="font-semibold text-ink">Sale history</h2>
              <p className="mt-1 text-xs text-muted">Showing all recorded sales, newest first.</p>
            </div>
            <button className="button-secondary" type="button" onClick={loadHistory} disabled={historyLoading}>
              {historyLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          <div className="px-5"><ErrorMessage error={historyError} /></div>
          {historyLoading && sales.length === 0 ? <div className="px-5"><Loading label="Loading sale history…" /></div> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-y border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-medium">When</th>
                    <th className="px-4 py-3 font-medium">Medicine / batch</th>
                    <th className="px-4 py-3 font-medium">Quantity</th>
                    <th className="px-4 py-3 font-medium">Sold by</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.map((sale) => (
                    <tr key={sale._id}>
                      <td className="px-5 py-4 text-ink">
                        {new Date(sale.soldAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-ink">{sale.medicineName || 'Medicine record unavailable'}</p>
                        <p className="mt-1 text-xs text-muted">
                          {sale.batchDetails?.map(({ batchNo, quantity: batchQuantity }) =>
                            `${batchNo} (${batchQuantity})`).join(', ') || 'Batch details unavailable'}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-ink">{sale.quantity}</td>
                      <td className="px-4 py-4 text-ink">{sale.soldBy}</td>
                      <td className="px-5 py-4 capitalize text-ink">{sale.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!historyLoading && sales.length === 0 && (
                <div className="px-5"><EmptyState>No sales recorded yet.</EmptyState></div>
              )}
            </div>
          )}
        </article>
      )}
    </section>
  );
}
