const DAY_MS = 24 * 60 * 60 * 1000;

export function getTodayISTString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function formatIsoDate(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One display format for every date in the app: "21 Dec 2026" (date-only values, e.g. expiry). */
export function formatDate(value) {
  const iso = formatIsoDate(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** Timestamps are always shown in IST: "21 Dec 2026, 14:05". */
export function formatIstTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).map(({ type, value: part }) => [type, part]),
  );
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function formatIstShortTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

export function getDaysLeftInIST(expiryDate) {
  const iso = formatIsoDate(expiryDate);
  if (!iso) return 0;
  const todayIso = getTodayISTString();
  const [ey, em, ed] = iso.split('-').map(Number);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const expiryUtc = Date.UTC(ey, em - 1, ed);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((expiryUtc - todayUtc) / DAY_MS);
}

export function getBatchStatus(medicine) {
  const daysLeft = typeof medicine.daysLeft === 'number'
    ? medicine.daysLeft
    : getDaysLeftInIST(medicine.expiryDate);

  if (daysLeft < 0) {
    return { kind: 'expired', daysLeft, label: 'Expired · Blocked' };
  }
  if (daysLeft <= 30) {
    return {
      kind: 'expiring',
      daysLeft,
      label: daysLeft === 0 ? 'Expires today' : `Expiring in ${daysLeft}d`,
    };
  }
  if (medicine.quantity <= medicine.reorderLevel) {
    return { kind: 'low', daysLeft, label: 'Low stock' };
  }
  return { kind: 'healthy', daysLeft, label: 'Safe to sell' };
}

export function isLowStock(medicine) {
  return medicine.quantity <= medicine.reorderLevel;
}

export function getSupplierChannels(medicine) {
  const hasEmail = Boolean(medicine?.supplierEmail?.trim());
  const hasPhone = Boolean(medicine?.supplierPhone?.trim());
  if (hasEmail && hasPhone) return 'Email & WhatsApp';
  if (hasEmail) return 'Email';
  if (hasPhone) return 'WhatsApp';
  return 'No contact on file';
}

/** "18 days left", "expires today" or "expired 3 days ago", relative to today in IST. */
export function expiryCountdown(expiryDate) {
  if (!formatIsoDate(expiryDate)) return '';
  const days = getDaysLeftInIST(expiryDate);
  const plural = (count) => `${count} day${count === 1 ? '' : 's'}`;
  if (days < 0) return `expired ${plural(-days)} ago`;
  if (days === 0) return 'expires today';
  return `${plural(days)} left`;
}
