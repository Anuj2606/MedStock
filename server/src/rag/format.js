const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2027-01-05' -> '5 Jan 2027' */
export function formatDay(iso) {
  const [year, month, day] = String(iso).split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function money(value) {
  const amount = Number(value);
  const digits = Number.isInteger(amount) ? 0 : 2;
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
}

export function daysPhrase(daysLeft) {
  if (daysLeft < 0) return `expired ${plural(-daysLeft, 'day')} ago`;
  if (daysLeft === 0) return 'expires today';
  return `${plural(daysLeft, 'day')} left`;
}

/** Bulleted lines, capped so replies stay short. */
export function bulletList(lines, limit = 10) {
  const shown = lines.slice(0, limit).map((line) => `• ${line}`);
  if (lines.length > limit) shown.push(`…and ${lines.length - limit} more.`);
  return shown.join('\n');
}
