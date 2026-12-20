export default function Pagination({ page, totalPages, totalItems, itemLabel = 'items', onChange }) {
  if (totalPages <= 1) return null;

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-surface-container-high bg-surface-container-low/50 px-4 py-2">
      <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
        Page {page} / {totalPages} · {totalItems} {itemLabel}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className="button-small py-0.5"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          Prev
        </button>
        <button
          type="button"
          className="button-small py-0.5"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
