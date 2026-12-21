import { useEffect, useRef } from 'react';

/**
 * Native <dialog> modal. Closes on Esc, backdrop click, or the close button.
 * Focus moves inside on open (to the [data-autofocus] element, else the first
 * focusable one) and returns to the trigger on close.
 * Mount it only while it should be open: {open && <Modal ...>}.
 */
export default function Modal({
  titleId,
  title,
  onClose,
  busy = false,
  widthClass = 'max-w-lg',
  children,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    const target = dialog.querySelector('[data-autofocus]');
    if (target) target.focus();

    function handleCancel(event) {
      event.preventDefault();
      if (!busyRef.current) closeRef.current();
    }
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && document.contains(trigger)) trigger.focus();
    };
  }, []);

  function handleBackdropClick(event) {
    if (event.target === dialogRef.current && !busy) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-modal="true"
      onClick={handleBackdropClick}
      className={`m-auto w-[calc(100%-2rem)] ${widthClass} rounded-lg border border-outline-variant bg-surface-container-lowest p-0 text-on-surface shadow-sm backdrop:bg-on-surface/40`}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-surface-container-high px-4 py-3">
          <h2 id={titleId} className="font-headline text-[18px] font-semibold text-on-surface">
            {title}
          </h2>
          <button
            type="button"
            className="button-small shrink-0"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
        <div className="min-h-0 overflow-auto px-4 py-3">{children}</div>
      </div>
    </dialog>
  );
}
