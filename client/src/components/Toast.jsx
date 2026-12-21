import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const ToastContext = createContext(null);
const DISMISS_AFTER_MS = 4000;

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

function ToastItem({ toast, onDismiss }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), DISMISS_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const isError = toast.kind === 'error';
  return (
    <div
      className={`pointer-events-auto flex items-start gap-2 rounded-md border px-3 py-2.5 shadow-sm ${
        isError
          ? 'border-error bg-error-container text-on-error-container'
          : 'border-success/30 bg-success-container text-on-success-container'
      }`}
    >
      <span className="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">
        {isError ? 'error' : 'check_circle'}
      </span>
      <p className="min-w-0 flex-1 font-label text-label-lg">{toast.message}</p>
      <button
        type="button"
        className="shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          close
        </span>
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback((kind, message) => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-3), { id, kind, message }]);
  }, []);

  const api = useMemo(() => ({
    success: (message) => push('success', message),
    error: (message) => push('error', message),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:w-96">
        <div role="status" className="flex w-full flex-col gap-2">
          {toasts.filter((toast) => toast.kind === 'success').map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </div>
        <div role="alert" className="flex w-full flex-col gap-2">
          {toasts.filter((toast) => toast.kind === 'error').map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}
