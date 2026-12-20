import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import StatusBadge from '../components/StatusBadge.jsx';

export default function Restock({ token, draftId, initialMedicineId = '' }) {
  const [medicines, setMedicines] = useState([]);
  const [medicineId, setMedicineId] = useState(initialMedicineId);
  const [quantity, setQuantity] = useState('30');
  const [channel, setChannel] = useState('email');
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [editingMessage, setEditingMessage] = useState(false);
  const [whatsappLink, setWhatsappLink] = useState('');
  const [linkOpened, setLinkOpened] = useState(false);
  const [copied, setCopied] = useState(false);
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
          `Doosey created this ${savedDraft.channel === 'email' ? 'email' : 'WhatsApp'} draft. Nothing has been sent.`,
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

  async function deliver({ opened = false, targetChannel = channel } = {}) {
    if (!draft || editingMessage) return;
    if (targetChannel === 'email' && !window.confirm('Send this email restock request now?')) return;
    if (targetChannel === 'whatsapp' && opened && !window.confirm('Confirm that you opened WhatsApp for this draft?')) return;

    setSending(true);
    setActionError(null);
    setNotice('');
    try {
      const result = await api(`/restock/drafts/${draft._id}/send`, {
        token,
        method: 'POST',
        body: targetChannel === 'whatsapp' && opened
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

  function copyMessage() {
    if (!message) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(message).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const selected = medicines.find((medicine) => medicine._id === medicineId);
  const draftMedicine = draft
    ? medicines.find((medicine) => medicine._id === draft.medicineId) || selected
    : null;

  const supplierSummary = selected
    ? [selected.supplierName, selected.supplierEmail, selected.supplierPhone]
      .filter(Boolean)
      .join(' · ') || 'No supplier contact on file'
    : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Compact Page Header */}
      <section className="flex shrink-0 items-baseline gap-x-3 gap-y-0.5">
        <h1 className="page-title">Restock</h1>
        <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
          Create supplier drafts. Nothing is sent until you confirm.
        </p>
      </section>

      <div className="shrink-0 empty:hidden">
        <ErrorMessage error={error} />
        {loadingDraft && <Loading label="Loading saved restock draft…" />}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3 overflow-hidden lg:grid-cols-12">
        {/* Left: Create Draft Form (5 cols) */}
        <section className="flex min-h-0 flex-col rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-sm lg:col-span-5">
          <h2 className="font-headline text-[18px] font-semibold text-on-surface">
            Prepare draft
          </h2>

          {loading ? (
            <Loading label="Loading medicines…" />
          ) : medicines.length === 0 ? (
            <EmptyState>Add medicines before creating restock drafts.</EmptyState>
          ) : (
            <form className="mt-4 flex min-h-0 flex-1 flex-col gap-3.5" onSubmit={createDraft}>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-on-surface">Medicine batch</span>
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

              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Quantity to request"
                  type="number"
                  min="1"
                  step="1"
                  mono
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg text-on-surface">Channel</span>
                  <select
                    className="input-control"
                    value={channel}
                    onChange={(event) => {
                      setChannel(event.target.value);
                      setDraft(null);
                      setMessage('');
                      setEditingMessage(false);
                      setWhatsappLink('');
                      setLinkOpened(false);
                      setActionError(null);
                      setNotice('');
                    }}
                  >
                    <option value="email">Email</option>
                    <option value="whatsapp">WhatsApp</option>
                  </select>
                </label>
              </div>

              {selected && (
                <div className="rounded-md bg-surface-container-low px-3 py-2 font-body text-[13px] text-on-surface-variant">
                  Supplier: {supplierSummary}
                </div>
              )}

              <button
                className="button-primary mt-auto w-full"
                type="submit"
                disabled={creating || !medicineId}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  edit_document
                </span>
                <span>{creating ? 'Creating draft…' : 'Create restock draft'}</span>
              </button>
            </form>
          )}
        </section>

        {/* Right: Draft Review & Confirmation Gate (7 cols) */}
        <section className="flex min-h-0 flex-col rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-sm lg:col-span-7">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-surface-container-high pb-3">
            <div className="min-w-0">
              <h2 className="font-headline text-[18px] font-semibold text-on-surface">
                Draft review
              </h2>
              <p className="truncate font-body text-label-sm text-on-surface-variant">
                {draft
                  ? `${draftMedicine?.name || 'Medicine'} · ${draft.quantity} unit${draft.quantity === 1 ? '' : 's'}${draftMedicine?.supplierName ? ` · ${draftMedicine.supplierName}` : ''}`
                  : 'Create a restock draft on the left to review and confirm.'}
              </p>
            </div>
            {draft ? (
              draft.status === 'sent' ? (
                <StatusBadge variant="healthy">Sent</StatusBadge>
              ) : (
                <StatusBadge variant="expiring" icon="lock">
                  Nothing has been sent
                </StatusBadge>
              )
            ) : (
              <StatusBadge variant="neutral" icon="lock">
                No active draft
              </StatusBadge>
            )}
          </div>

          <div className="mt-2 shrink-0 space-y-2 empty:hidden">
            <ErrorMessage error={actionError} />
            {notice && (
              <p
                className="rounded-md border border-success/30 bg-success-container px-3 py-1.5 font-label text-label-sm text-on-success-container"
                role="status"
              >
                {notice}
              </p>
            )}
          </div>

          {!draft ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <span
                className="material-symbols-outlined text-[36px] text-outline"
                aria-hidden="true"
              >
                edit_document
              </span>
              <p className="mt-2 font-title text-title-md text-on-surface">
                Ready to prepare a restock draft
              </p>
              <p className="mt-1 max-w-sm font-body text-body-md text-on-surface-variant">
                Pick a batch, quantity, and channel on the left. You can edit the drafted message before confirming.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2">
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <label
                    htmlFor="draft-message"
                    className="font-label text-label-lg text-on-surface"
                  >
                    Drafted message
                  </label>
                  <div className="flex items-center gap-1.5">
                    {draft.status !== 'sent' && !editingMessage && (
                      <button
                        type="button"
                        className="button-small"
                        onClick={() => {
                          setMessage(draft.message);
                          setActionError(null);
                          setEditingMessage(true);
                        }}
                        disabled={sending || savingMessage}
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          edit
                        </span>
                        <span>Edit</span>
                      </button>
                    )}
                    <button type="button" onClick={copyMessage} className="button-small">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        content_copy
                      </span>
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <textarea
                  id="draft-message"
                  readOnly={!editingMessage}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  className={`min-h-0 w-full flex-1 resize-none rounded-md border border-outline-variant p-3.5 font-body text-body-md text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${
                    editingMessage ? 'bg-surface-container-lowest' : 'bg-surface-container-low'
                  }`}
                />
              </div>

              {draft.status !== 'sent' && editingMessage && (
                <div className="mt-3 flex shrink-0 gap-2 border-t border-surface-container-high pt-3">
                  <button
                    className="button-primary"
                    type="button"
                    onClick={saveMessage}
                    disabled={savingMessage || !message.trim()}
                  >
                    {savingMessage ? 'Saving…' : 'Save draft'}
                  </button>
                  <button
                    className="button-secondary py-2"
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

              {draft.status !== 'sent' && !editingMessage && (
                <div className="mt-3 grid shrink-0 grid-cols-1 gap-2.5 border-t border-surface-container-high pt-3 sm:grid-cols-2">
                  {draft.channel === 'email' ? (
                    <button
                      type="button"
                      onClick={() => deliver({ targetChannel: 'email' })}
                      disabled={sending}
                      className="button-primary sm:col-span-2"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        mail
                      </span>
                      <span>{sending ? 'Sending email…' : 'Confirm & send email'}</span>
                    </button>
                  ) : !whatsappLink ? (
                    <button
                      type="button"
                      onClick={() => deliver({ targetChannel: 'whatsapp' })}
                      disabled={sending}
                      className="button-outline-primary sm:col-span-2"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        chat
                      </span>
                      <span>{sending ? 'Preparing link…' : 'Open WhatsApp link'}</span>
                    </button>
                  ) : (
                    <>
                      <a
                        className="button-outline-primary"
                        href={whatsappLink}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setLinkOpened(true)}
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          chat
                        </span>
                        <span>Open WhatsApp</span>
                      </a>
                      <button
                        className="button-primary"
                        type="button"
                        onClick={() => deliver({ opened: true, targetChannel: 'whatsapp' })}
                        disabled={sending || !linkOpened}
                      >
                        <span>{sending ? 'Confirming…' : 'I opened WhatsApp'}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
