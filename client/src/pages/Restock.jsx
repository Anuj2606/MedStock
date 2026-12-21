import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { EmptyState, ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import OrderDetailModal from '../components/OrderDetailModal.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { formatIstShortTime, formatIstTimestamp } from '../utils/batchStatus.js';
import { friendlyMessage } from '../utils/errors.js';
import { fieldErrorsFromApi, isWholeNumber, useFormErrors } from '../utils/forms.js';
import { ORDER_STATUS_LABEL, orderBadgeVariant } from '../utils/orders.js';

const PREFS_KEY = 'medstock-restock-prefs';

function readPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}

function rememberPrefs(medicineId, { quantity, channel }) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), [medicineId]: { quantity, channel } }));
  } catch {
    // Storage can be unavailable (private mode); remembering is optional.
  }
}

const STATUS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'drafted', label: 'Drafted' },
  { id: 'sent', label: 'Sent' },
  { id: 'dispatched', label: 'Dispatched' },
  { id: 'cancelled', label: 'Cancelled' },
];

function validateDraft(values) {
  const found = {};
  if (!values.medicineId) found.medicineId = 'Choose a medicine batch.';
  if (!isWholeNumber(values.quantity) || Number(values.quantity) < 1) {
    found.quantity = 'Enter a whole number of 1 or more.';
  }
  return found;
}

function formatHistoryDate(value) {
  return value ? formatIstTimestamp(value) : '—';
}

export default function Restock({
  token,
  draftId,
  initialMedicineId = '',
  focusLiveOrders = false,
  onOpenLiveOrders,
}) {
  const [medicines, setMedicines] = useState([]);
  const [liveOrders, setLiveOrders] = useState([]);
  const toast = useToast();
  const { errors, setErrors, validateAll, checkField, clearErrors } = useFormErrors(validateDraft);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [orderFilter, setOrderFilter] = useState('all');
  const [detailOrderId, setDetailOrderId] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);
  const [cancelling, setCancelling] = useState(false);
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
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState(null);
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

  // Auto-refresh pauses while a dialog is open so the details do not change underneath the user.
  const refreshPaused = Boolean(detailOrderId || confirmAction);
  const pausedRef = useRef(refreshPaused);
  pausedRef.current = refreshPaused;
  const wasPaused = useRef(false);

  const loadLiveOrders = useCallback(async ({ showLoading = true } = {}) => {
    if (showLoading) setOrdersLoading(true);
    setOrdersError(null);
    try {
      const result = await api('/restock/orders', { token });
      setLiveOrders(result.orders);
      setLastUpdated(new Date());
    } catch (requestError) {
      setOrdersError(requestError);
    } finally {
      if (showLoading) setOrdersLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (wasPaused.current && !refreshPaused) loadLiveOrders({ showLoading: false });
    wasPaused.current = refreshPaused;
  }, [refreshPaused, loadLiveOrders]);

  useEffect(() => {
    loadLiveOrders();
    const refreshInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !pausedRef.current) {
        loadLiveOrders({ showLoading: false });
      }
    }, 15000);
    const refreshOnFocus = () => {
      if (!pausedRef.current) loadLiveOrders({ showLoading: false });
    };
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.clearInterval(refreshInterval);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [loadLiveOrders]);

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
        setNotice(savedDraft.status === 'dispatched'
          ? 'This restock order has been dispatched.'
          : savedDraft.status === 'sent'
            ? 'This restock request has been sent.'
            : `Doosey created this ${savedDraft.channel === 'email' ? 'email' : 'WhatsApp'} draft. Nothing has been sent.`);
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
    if (!validateAll({ medicineId, quantity }, event.currentTarget)) return;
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
      toast.success('Draft created. Nothing has been sent.');
      rememberPrefs(medicineId, { quantity: Number(quantity), channel });
    } catch (requestError) {
      setActionError(requestError);
      setErrors(fieldErrorsFromApi(requestError));
      toast.error(friendlyMessage(requestError));
    } finally {
      setCreating(false);
    }
  }

  async function deliver({ opened = false, targetChannel = channel } = {}) {
    if (!draft || editingMessage) return;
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
          ? targetChannel === 'email'
            ? 'Restock email sent with a unique supplier dispatch link.'
            : 'Restock request marked as sent.'
          : 'Open the WhatsApp link, then confirm that you opened it.',
      );
      if (result.draft.status === 'sent') {
        toast.success(targetChannel === 'email' ? 'Restock email sent.' : 'Restock order marked as sent.');
        await loadLiveOrders({ showLoading: false });
      }
    } catch (requestError) {
      setActionError(requestError);
      toast.error(friendlyMessage(requestError));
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
      toast.success('Draft updated. Nothing has been sent.');
    } catch (requestError) {
      setActionError(requestError);
      toast.error(friendlyMessage(requestError));
    } finally {
      setSavingMessage(false);
    }
  }

  async function cancelOrder(order) {
    setCancelling(true);
    try {
      const result = await api(`/restock/drafts/${order._id}/cancel`, {
        token,
        method: 'POST',
        body: { confirm: true },
      });
      if (draft && draft._id === order._id) {
        setDraft(result.draft);
        setEditingMessage(false);
        setWhatsappLink('');
        setLinkOpened(false);
        setNotice('');
      }
      toast.success('Order cancelled. Nothing was sent.');
      setDetailOrderId('');
      setConfirmAction(null);
      await loadLiveOrders({ showLoading: false });
    } catch (requestError) {
      setConfirmAction(null);
      toast.error(friendlyMessage(requestError));
      await loadLiveOrders({ showLoading: false });
    } finally {
      setCancelling(false);
    }
  }

  async function confirmCurrentAction() {
    if (!confirmAction) return;
    if (confirmAction.type === 'cancel') {
      await cancelOrder(confirmAction.order);
      return;
    }
    const options = confirmAction.type === 'send-email'
      ? { targetChannel: 'email' }
      : { opened: true, targetChannel: 'whatsapp' };
    await deliver(options);
    setConfirmAction(null);
  }

  function copyMessage() {
    if (!message) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(message).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const visibleOrders = orderFilter === 'all'
    ? liveOrders
    : liveOrders.filter((order) => order.status === orderFilter);
  const detailOrder = detailOrderId
    ? liveOrders.find((order) => order._id === detailOrderId) || null
    : null;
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
      <section className={`flex shrink-0 items-center justify-between gap-3 ${focusLiveOrders ? 'hidden' : ''}`}>
        <div className="flex min-w-0 items-baseline gap-x-3 gap-y-0.5">
          <h1 className="page-title">Restock</h1>
          <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
            Create supplier drafts. Nothing is sent until you confirm.
          </p>
        </div>
        <button
          type="button"
          className="button-secondary shrink-0"
          onClick={onOpenLiveOrders}
        >
          <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
            inventory
          </span>
          <span>Live orders</span>
        </button>
      </section>

      <div className={`shrink-0 empty:hidden ${focusLiveOrders ? 'hidden' : ''}`}>
        <ErrorMessage error={error} />
        {loadingDraft && <Loading label="Loading saved restock draft…" />}
      </div>

      <div className={`grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3 overflow-hidden lg:grid-cols-12 ${focusLiveOrders ? 'hidden' : ''}`}>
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
            <form className="mt-4 flex min-h-0 flex-1 flex-col gap-3.5" onSubmit={createDraft} noValidate>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-on-surface">Medicine batch</span>
                <select
                  className={`input-control ${errors.medicineId ? 'border-error' : ''}`}
                  name="medicineId"
                  aria-invalid={errors.medicineId ? 'true' : undefined}
                  value={medicineId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setMedicineId(nextId);
                    const remembered = readPrefs()[nextId];
                    if (remembered) {
                      setQuantity(String(remembered.quantity));
                      if (remembered.channel && remembered.channel !== channel) {
                        setChannel(remembered.channel);
                        setDraft(null);
                        setMessage('');
                        setEditingMessage(false);
                        setWhatsappLink('');
                        setLinkOpened(false);
                        setNotice('');
                      }
                    }
                    if (errors.medicineId) checkField('medicineId', { medicineId: nextId, quantity });
                  }}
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
                  name="quantity"
                  error={errors.quantity}
                  onBlur={() => checkField('quantity', { medicineId, quantity })}
                  type="number"
                  min="1"
                  step="1"
                  mono
                  value={quantity}
                  onChange={(event) => {
                    setQuantity(event.target.value);
                    if (errors.quantity) checkField('quantity', { medicineId, quantity: event.target.value });
                  }}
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
                {creating ? <Spinner /> : (
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    edit_document
                  </span>
                )}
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
              draft.status === 'cancelled' ? (
                <StatusBadge variant="neutral">Cancelled</StatusBadge>
              ) : draft.status === 'dispatched' ? (
                <StatusBadge variant="healthy">Dispatched</StatusBadge>
              ) : draft.status === 'sent' ? (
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
            <ErrorMessage error={actionError} quiet />
            {notice && (
              <p
                className="rounded-md border border-success/30 bg-success-container px-3 py-1.5 font-label text-label-sm text-on-success-container"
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
                    {draft.status === 'drafted' && !editingMessage && (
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
                  className={`min-h-0 w-full flex-1 resize-none rounded-md border border-outline-variant p-3.5 font-body text-body-md text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary ${
                    editingMessage ? 'bg-surface-container-lowest' : 'bg-surface-container-low'
                  }`}
                />
              </div>

              {draft.status === 'drafted' && editingMessage && (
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

              {draft.status === 'drafted' && !editingMessage && (
                <div className="mt-3 grid shrink-0 grid-cols-1 gap-2.5 border-t border-surface-container-high pt-3 sm:grid-cols-2">
                  {draft.channel === 'email' && (
                    <p className="font-body text-label-sm text-on-surface-variant sm:col-span-2">
                      A unique supplier dispatch link is added to each confirmed email.
                    </p>
                  )}
                  {draft.channel === 'email' ? (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'send-email' })}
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
                        onClick={() => setConfirmAction({ type: 'whatsapp-opened' })}
                        disabled={sending || !linkOpened}
                      >
                        <span>{sending ? 'Confirming…' : 'I opened WhatsApp'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="button-secondary sm:col-span-2"
                    onClick={() => setConfirmAction({ type: 'cancel', order: draft })}
                    disabled={sending}
                  >
                    Cancel this draft
                  </button>
                </div>
              )}

            </>
          )}
        </section>
      </div>

      {focusLiveOrders && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest p-3 shadow-sm">
        <div className="mb-2 flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h2 className="font-headline text-[16px] font-semibold text-on-surface">
              Live orders
            </h2>
            <p className="font-body text-label-sm text-on-surface-variant">
              {lastUpdated ? `Last updated at ${formatIstShortTime(lastUpdated)}` : 'Not updated yet'}
              {refreshPaused ? ' · refresh paused while a dialog is open' : ' · refreshes every 15 seconds'}
            </p>
          </div>
          <button
            type="button"
            className="button-small"
            onClick={loadLiveOrders}
            disabled={ordersLoading}
            aria-label="Refresh live orders"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              refresh
            </span>
            <span>{ordersLoading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
        <div className="mb-2 flex shrink-0 flex-wrap items-center gap-1.5" role="group" aria-label="Filter orders by status">
          {STATUS_FILTERS.map((option) => {
            const count = option.id === 'all'
              ? liveOrders.length
              : liveOrders.filter((order) => order.status === option.id).length;
            const active = orderFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => setOrderFilter(option.id)}
                className={active
                  ? 'whitespace-nowrap rounded-full bg-primary px-3 py-1 font-label text-label-sm text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
                  : 'whitespace-nowrap rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-on-surface hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
              >
                {option.label} ({count})
              </button>
            );
          })}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {ordersLoading && liveOrders.length === 0 ? (
            <SkeletonRows rows={5} label="Loading live orders…" />
          ) : ordersError ? (
            <ErrorMessage error={ordersError} />
          ) : liveOrders.length === 0 ? (
            <EmptyState>No live orders yet.</EmptyState>
          ) : visibleOrders.length === 0 ? (
            <EmptyState>No {orderFilter} orders.</EmptyState>
          ) : (
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-surface-container-lowest">
                <tr className="border-b border-outline-variant font-label text-label-sm text-on-surface-variant">
                  <th className="px-3 py-2">Supplier</th>
                  <th className="px-3 py-2">Order lines</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Sent</th>
                  <th className="px-3 py-2">Dispatched</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.map((order) => (
                  <tr
                    key={order._id}
                    className="cursor-pointer border-b border-surface-container-high font-body text-body-md text-on-surface hover:bg-surface-container-low"
                    onClick={(event) => {
                      event.currentTarget.querySelector('button[data-details]')?.focus();
                      setDetailOrderId(order._id);
                    }}
                  >
                    <td className="px-3 py-2">
                      {order.supplierName}
                    </td>
                    <td className="px-3 py-2">
                      {(Array.isArray(order.lines) ? order.lines : []).map((line) => (
                        <div key={`${line.medicineId}-${line.batchNo}`}>
                          {line.medicineName} · {line.batchNo} · {line.quantity}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge variant={orderBadgeVariant(order.status)}>
                        {ORDER_STATUS_LABEL[order.status] || order.status}
                      </StatusBadge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatHistoryDate(order.sentAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatHistoryDate(order.dispatchedAt)}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        data-details
                        className="button-small"
                        aria-haspopup="dialog"
                        aria-label={`View details for order to ${order.supplierName}`}
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        </section>
      )}

      {detailOrder && (
        <OrderDetailModal
          order={detailOrder}
          onClose={() => setDetailOrderId('')}
          onCancelOrder={(order) => setConfirmAction({ type: 'cancel', order })}
        />
      )}

      {confirmAction && (
        <ConfirmDialog
          title={{
            'send-email': 'Send this order?',
            'whatsapp-opened': 'Confirm WhatsApp message',
            cancel: 'Cancel this order?',
          }[confirmAction.type]}
          message={{
            'send-email': `Send this order to ${draft?.supplierName || draftMedicine?.supplierName || 'the supplier'}${draft?.supplierEmail ? ` (${draft.supplierEmail})` : ''}? Nothing is sent until you confirm.`,
            'whatsapp-opened': `Confirm that you opened WhatsApp${draftMedicine?.supplierPhone ? ` for ${draftMedicine.supplierPhone}` : ''} and sent this message. The order will be marked as sent.`,
            cancel: `Cancel this order to ${confirmAction.order?.supplierName || 'the supplier'}? A cancelled order cannot be sent later.`,
          }[confirmAction.type]}
          confirmLabel={{
            'send-email': 'Send order',
            'whatsapp-opened': 'Yes, I sent it',
            cancel: 'Cancel order',
          }[confirmAction.type]}
          busyLabel={confirmAction.type === 'cancel' ? 'Cancelling…' : 'Sending…'}
          cancelLabel={confirmAction.type === 'cancel' ? 'Keep order' : 'Go back'}
          danger={confirmAction.type === 'cancel'}
          busy={confirmAction.type === 'cancel' ? cancelling : sending}
          onConfirm={confirmCurrentAction}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  );
}
