export function SkeletonBlock({ className = '' }) {
  return <div className={`animate-pulse rounded-md bg-surface-container-high ${className}`} aria-hidden="true" />;
}

/** Placeholder rows for a list or table while it loads. */
export function SkeletonRows({ rows = 5, label = 'Loading…' }) {
  return (
    <div className="space-y-2 py-2" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <SkeletonBlock key={index} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function SkeletonCards({ count = 3, label = 'Loading…' }) {
  return (
    <div className="grid grid-cols-3 gap-3" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBlock key={index} className="h-20" />
      ))}
    </div>
  );
}
