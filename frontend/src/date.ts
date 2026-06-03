const DAY_MS = 24 * 60 * 60 * 1000;

export function formatLocalDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  date.setTime(date.getTime() + days * DAY_MS);
  return formatLocalDate(date);
}

export function recentRange(days: number, end = formatLocalDate()) {
  return {
    from: addDays(end, -(days - 1)),
    to: end,
  };
}

