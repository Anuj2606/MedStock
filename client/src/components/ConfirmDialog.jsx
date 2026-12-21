import { useId } from 'react';
import Modal from './Modal.jsx';
import Spinner from './Spinner.jsx';

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  busyLabel = 'Working…',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <Modal titleId={titleId} title={title} onClose={onCancel} busy={busy} widthClass="max-w-md">
      <p id={descriptionId} className="font-body text-body-md text-on-surface-variant">
        {message}
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="button-secondary"
          onClick={onCancel}
          disabled={busy}
          data-autofocus
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={danger
            ? 'inline-flex items-center justify-center gap-1.5 rounded-md bg-error px-3.5 py-2 font-label text-label-lg text-on-error shadow-sm transition-colors duration-state-change ease-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
            : 'button-primary'}
          onClick={onConfirm}
          disabled={busy}
          aria-describedby={descriptionId}
        >
          {busy && <Spinner />}
          <span>{busy ? busyLabel : confirmLabel}</span>
        </button>
      </div>
    </Modal>
  );
}
