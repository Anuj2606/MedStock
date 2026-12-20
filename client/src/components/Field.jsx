export default function Field({ label, mono = false, hint, className = '', ...props }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="font-label text-label-lg text-on-surface">{label}</span>
      <input
        className={mono ? 'input-control-mono tabular-nums' : 'input-control'}
        {...props}
      />
      {hint && <span className="font-body text-label-sm text-on-surface-variant">{hint}</span>}
    </label>
  );
}
