import { useId } from 'react';

export default function Field({ label, mono = false, hint, error, className = '', ...props }) {
  const messageId = useId();
  const describedBy = error || hint ? messageId : undefined;
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="font-label text-label-lg text-on-surface">{label}</span>
      <input
        className={`${mono ? 'input-control-mono tabular-nums' : 'input-control'} ${error ? 'border-error' : ''}`}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...props}
      />
      {error ? (
        <span id={messageId} className="font-body text-label-sm text-error">{error}</span>
      ) : hint ? (
        <span id={messageId} className="font-body text-label-sm text-on-surface-variant">{hint}</span>
      ) : null}
    </label>
  );
}
