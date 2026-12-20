export default function StatusBadge({ variant = 'healthy', icon, children }) {
  const styles = {
    expired: 'bg-error-container text-on-error-container',
    expiring: 'bg-warning-container text-on-warning-container',
    low: 'bg-secondary-container text-on-secondary-container',
    healthy: 'bg-success-container text-on-success-container',
    neutral: 'bg-surface-container-high text-on-surface-variant',
  };

  const defaultIcons = {
    expired: 'block',
    expiring: 'schedule',
    low: 'trending_down',
    healthy: 'check_circle',
    neutral: null,
  };

  const resolvedIcon = icon === undefined ? defaultIcons[variant] : icon;

  return (
    <span
      role="status"
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-label text-label-sm ${styles[variant] || styles.neutral}`}
    >
      {resolvedIcon && (
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          {resolvedIcon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
