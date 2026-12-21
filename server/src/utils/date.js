export function getTodayInIST() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return `${values.year}-${values.month}-${values.day}`;
}

export function dateOnlyToDate(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

export function dateOnlyToIstDate(value) {
  return new Date(`${value}T00:00:00+05:30`);
}

export function addDaysToDateOnly(value, days) {
  const date = dateOnlyToDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isPastDateInIST(date) {
  return date.toISOString().slice(0, 10) < getTodayInIST();
}
