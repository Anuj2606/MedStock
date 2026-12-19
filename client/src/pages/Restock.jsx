import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';

export default function Restock({ token, draftId }) {
  const [medicines, setMedicines] = useState([]);
  const [medicineId, setMedicineId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [channel, setChannel] = useState('email');
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [editingMessage, setEditingMessage] = useState(false);
  const [whatsappLink, setWhatsappLink] = useState('');
  const [linkOpened, setLinkOpened] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingMessage, setSavingMessage] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [sending, setSending] = useState(false);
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

  useEffect(() => {
    if (!draftId) return undefined;

    let active = true;
    setLoadingDraft(true);
    setActionError(null);
    api(`/restock/drafts/${draftId}`, { token })
      .then(({ draft: savedDraft }) => {
        if (!active) return;
        setDraft(savedDraft);
        setMessage(savedDraft.message);
        setMedicineId(savedDraft.medicineId);
        setQuantity(String(savedDraft.quantity));
        setChannel(savedDraft.channel);
        setEditingMessage(false);
        setWhatsappLink('');
        setLinkOpened(false);
        setNotice(
          `Doosey created this ${savedDraft.channel === 'email' ? 'email' : 'WhatsApp'} draft. Nothing has been sent; review or edit the message below.`,
        );
      })
      .catch((requestError) => {
        if (active) setActionError(requestError);
      })
      .finally(() => {
        if (active) setLoadingDraft(false);
      });

    return () => {
      active = false;
    };
  }, [draftId, token]);

  async function createDraft(event) {
    event.preventDefault();
    setCreating(true);
    setActionError(null);
    setNotice('');
    setWhatsappLink('');
    setLinkOpened(false);
    try {
      const result = await api('/restock/drafts', {
        token,
        method: 'POST',
        body: { medicineId, quantity: Number(quantity), channel },
      });
      setDraft(result.draft);
      setMessage(result.draft.message);
      setEditingMessage(false);
      setNotice('Draft created. Nothing has been sent.');
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setCreating(false);
    }
  }

  async function deliver({ opened = false } = {}) {
    if (!draft || editingMessage) return;
    if (channel === 'email' && !window.confirm('Send this email restock request now?')) return;
    if (channel === 'whatsapp' && opened && !window.confirm('Confirm that you opened WhatsApp for this draft?')) return;

    setSending(true);
    setActionError(null);
    setNotice('');
    try {
      const result = await api(`/restock/drafts/${draft._id}/send`, {
        token,
        method: 'POST',
        body: channel === 'whatsapp' && opened
          ? { confirm: true, opened: true }
          : { confirm: true },
      });
      setDraft(result.draft);
      setWhatsappLink(result.link || '');
      setLinkOpened(false);
      setNotice(
        result.draft.status === 'sent'
          ? 'Restock request marked as sent.'
          : 'Open the WhatsApp link, then confirm that you opened it.',
      );
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setSending(false);
    }
  }

  async function saveMessage() {
    if (!draft) return;
    setSavingMessage(true);
    setActionError(null);
    setNotice('');
    try {
      const result = await api(`/restock/drafts/${draft._id}`, {
        token,
        method: 'PUT',
        body: { message },
      });
      setDraft(result.draft);
      setMessage(result.draft.message);
      setEditingMessage(false);
      setWhatsappLink('');
      setLinkOpened(false);
      setNotice('Draft updated. Nothing has been sent.');
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setSavingMessage(false);
    }
  }

  const selected = medicines.find((medicine) => medicine._id === medicineId);

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-leaf">Supplier follow-up</p>
        <h1 className="page-title">Restock</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">Create a draft first. Email is only sent after confirmation; WhatsApp opens as a link.</p>
      </div>

      <ErrorMessage error={error} />
      {loadingDraft && <Loading label="Loading saved restock draft…" />}
      <article className="surface-card max-w-3xl">
        {loading ? <Loading label="Loading medicines…" /> : medicines.length === 0 ? (
          <EmptyState>Add medicines before creating restock drafts.</EmptyState>
        ) : (
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={createDraft}>
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-sm font-medium text-ink">Medicine batch</span>
              <select
                className="input-control"
                required
                value={medicineId}
                onChange={(event) => setMedicineId(event.target.value)}
              >
                {medicines.map((medicine) => (
                  <option value={medicine._id} key={medicine._id}>
                    {medicine.name} · {medicine.batchNo} · stock {medicine.quantity}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="Quantity to request"
              type="number"
              min="1"
              step="1"
              required
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Channel</span>
              <select className="input-control" value={channel} onChange={(event) => {
                setChannel(event.target.value);
                setDraft(null);
                setMessage('');
                setEditingMessage(false);
                setWhatsappLink('');
                setLinkOpened(false);
                setActionError(null);
              }}>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </label>
            {selected && (
              <p className="text-xs text-muted sm:col-span-2">
                Supplier: {channel === 'email'
                  ? selected.supplierEmail || 'No email on file'
                  : selected.supplierPhone || 'No phone on file'}
              </p>
            )}
            <div className="sm:col-span-2">
              <button className="button-primary" type="submit" disabled={creating || !medicineId}>
                {creating ? 'Creating draft…' : 'Create draft'}
              </button>
            </div>
          </form>
        )}
      </article>

      <ErrorMessage error={actionError} />
      {notice && <p className="text-sm font-medium text-leaf" role="status">{notice}</p>}
      {draft && (
        <article className="surface-card max-w-3xl">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">Restock draft</h2>
              <p className="mt-1 text-sm text-muted">
                {draft.channel === 'email' ? 'Email' : 'WhatsApp'} · {draft.status}
              </p>
            </div>
            <span className="rounded-full bg-mint px-3 py-1 text-xs font-semibold capitalize text-leaf">{draft.status}</span>
          </div>
          {editingMessage ? (
            <label className="mt-5 block space-y-1.5">
              <span className="text-sm font-medium text-ink">Message</span>
              <textarea
                className="input-control min-h-40 resize-y"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                required
                autoFocus
              />
            </label>
          ) : (
            <pre className="mt-5 whitespace-pre-wrap rounded-xl bg-canvas p-4 font-sans text-sm leading-6 text-ink">{draft.message}</pre>
          )}

          {draft.status !== 'sent' && !editingMessage && (
            <button
              className="button-secondary mt-5"
              type="button"
              onClick={() => {
                setMessage(draft.message);
                setActionError(null);
                setEditingMessage(true);
              }}
              disabled={sending || savingMessage}
            >
              Edit message
            </button>
          )}
          {draft.status !== 'sent' && editingMessage && (
            <div className="mt-5 flex flex-wrap gap-3">
              <button className="button-primary" type="button" onClick={saveMessage} disabled={savingMessage || !message.trim()}>
                {savingMessage ? 'Saving…' : 'Save draft'}
              </button>
              <button
                className="button-secondary"
                type="button"
                onClick={() => {
                  setMessage(draft.message);
                  setEditingMessage(false);
                  setActionError(null);
                }}
                disabled={savingMessage}
              >
                Cancel
              </button>
            </div>
          )}
          {draft.status !== 'sent' && draft.channel === 'email' && !editingMessage && (
            <button className="button-primary mt-5" type="button" onClick={() => deliver()} disabled={sending}>
              {sending ? 'Sending email…' : 'Confirm and send email'}
            </button>
          )}
          {draft.status !== 'sent' && draft.channel === 'whatsapp' && !whatsappLink && !editingMessage && (
            <button className="button-primary mt-5" type="button" onClick={() => deliver()} disabled={sending}>
              {sending ? 'Preparing link…' : 'Get WhatsApp link'}
            </button>
          )}
          {draft.status !== 'sent' && whatsappLink && !editingMessage && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <a
                className="button-primary inline-flex"
                href={whatsappLink}
                target="_blank"
                rel="noreferrer"
                onClick={() => setLinkOpened(true)}
              >
                Open WhatsApp
              </a>
              <button
                className="button-secondary"
                type="button"
                onClick={() => deliver({ opened: true })}
                disabled={sending || !linkOpened}
              >
                {sending ? 'Confirming…' : 'I opened WhatsApp'}
              </button>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
