import { useId, useState } from 'react';

export default function PasswordInput({ label, className = '', id, hint, error, ...props }) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id || generatedId;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label className="font-label text-label-lg text-on-surface" htmlFor={inputId}>
        {label}
      </label>
      <span className="relative block">
        <input
          id={inputId}
          className={`input-control pr-20 ${error ? 'border-error' : ''}`}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error || hint ? `${inputId}-message` : undefined}
          {...props}
        />
        <button
          className="absolute inset-y-0 right-1 my-auto rounded px-2 font-label text-label-sm text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          type="button"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </span>
      {error ? (
        <span id={`${inputId}-message`} className="font-body text-label-sm text-error">{error}</span>
      ) : hint ? (
        <span id={`${inputId}-message`} className="font-body text-label-sm text-on-surface-variant">{hint}</span>
      ) : null}
    </div>
  );
}
