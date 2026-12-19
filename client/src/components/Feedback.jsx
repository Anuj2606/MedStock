export function ErrorMessage({ error }) {
  if (!error) return null;

  const details = Array.isArray(error.details) ? error.details : [];
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      <p className="font-semibold">
        {error.message || 'Something went wrong.'}
        {error.code && <span className="ml-1 text-xs font-medium">({error.code})</span>}
      </p>
      {details.length > 0 && (
        <ul className="mt-2 list-inside list-disc space-y-1">
          {details.map((detail, index) => (
            <li key={`${detail.path}-${index}`}>
              {detail.path ? `${detail.path}: ` : ''}{detail.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return <p className="py-6 text-sm text-muted" role="status">{label}</p>;
}

export function EmptyState({ children = 'Nothing to show yet.' }) {
  return <p className="py-6 text-sm text-muted">{children}</p>;
}
