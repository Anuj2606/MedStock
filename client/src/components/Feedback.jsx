export function ErrorMessage({ error }) {
  if (!error) return null;

  const details = Array.isArray(error.details) ? error.details : [];
  return (
    <div
      className="flex items-start gap-2.5 rounded-md border border-error bg-error-container px-4 py-3 text-on-error-container"
      role="alert"
    >
      <span className="material-symbols-outlined shrink-0 text-[20px]" aria-hidden="true">
        error
      </span>
      <div className="font-body text-body-md">
        <p className="font-label text-label-lg">
          {error.message || 'Something went wrong.'}
          {error.code && error.code !== 'NOT_FOUND' && error.code !== 'ACCOUNT_NOT_FOUND' && (
            <span className="ml-1.5 font-mono text-mono-sm font-medium">({error.code})</span>
          )}
        </p>
        {details.length > 0 && (
          <ul className="mt-1.5 list-inside list-disc space-y-1 text-body-md">
            {details.map((detail, index) => (
              <li key={`${detail.path}-${index}`}>
                {detail.path ? `${detail.path}: ` : ''}{detail.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <p className="py-6 font-body text-body-md text-on-surface-variant" role="status">
      {label}
    </p>
  );
}

export function EmptyState({ children = 'Nothing to show yet.' }) {
  return (
    <p className="py-8 text-center font-body text-body-md text-on-surface-variant">
      {children}
    </p>
  );
}
