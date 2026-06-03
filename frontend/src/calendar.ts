import { CountResponse } from './api';
import { addDays, formatLocalDate, parseDateKey } from './date';

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export type CalendarCell = {
  date: string;
  dayOfMonth: number;
  inMonth: boolean;
  isToday: boolean;
  count: number;
  updatedAt: string | null;
};

export type MonthStats = {
  total: number;
  activeDays: number;
  average: number;
  bestDay: CountResponse | null;
  longestStreak: number;
};

export type WeekdayStat = {
  label: string;
  total: number;
};

export function monthRange(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  const from = formatLocalDate(new Date(year, month - 1, 1));
  const to = formatLocalDate(new Date(year, month, 0));
  return { from, to };
}

export function currentMonthKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function shiftMonth(monthKey: string, delta: number) {
  const [year, month] = monthKey.split('-').map(Number);
  return currentMonthKey(new Date(year, month - 1 + delta, 1));
}

export function formatMonthTitle(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
  }).format(new Date(year, month - 1, 1));
}

export function buildMonthGrid(
  monthKey: string,
  counts: CountResponse[],
  today = formatLocalDate(),
): CalendarCell[] {
  const { from, to } = monthRange(monthKey);
  const fromDate = parseDateKey(from);
  const mondayOffset = (fromDate.getDay() + 6) % 7;
  const gridStart = addDays(from, -mondayOffset);
  const toDate = parseDateKey(to);
  const trailingDays = 6 - ((toDate.getDay() + 6) % 7);
  const gridEnd = addDays(to, trailingDays);
  const byDate = new Map(counts.map((item) => [item.date, item]));
  const cells: CalendarCell[] = [];
  let cursor = gridStart;

  while (cursor <= gridEnd) {
    const date = parseDateKey(cursor);
    const record = byDate.get(cursor);
    cells.push({
      date: cursor,
      dayOfMonth: date.getDate(),
      inMonth: cursor >= from && cursor <= to,
      isToday: cursor === today,
      count: record?.count ?? 0,
      updatedAt: record?.updated_at ?? null,
    });
    cursor = addDays(cursor, 1);
  }

  return cells;
}

export function calculateMonthStats(counts: CountResponse[]): MonthStats {
  let total = 0;
  let activeDays = 0;
  let bestDay: CountResponse | null = null;
  let currentStreak = 0;
  let longestStreak = 0;

  for (const item of counts) {
    total += item.count;
    if (item.count > 0) {
      activeDays += 1;
      currentStreak += 1;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }

    if (!bestDay || item.count > bestDay.count) {
      bestDay = item;
    }
  }

  return {
    total,
    activeDays,
    average: counts.length ? total / counts.length : 0,
    bestDay: bestDay && bestDay.count > 0 ? bestDay : null,
    longestStreak,
  };
}

export function weekdayStats(counts: CountResponse[]): WeekdayStat[] {
  const totals = WEEKDAY_LABELS.map((label) => ({ label, total: 0 }));
  for (const item of counts) {
    const weekdayIndex = (parseDateKey(item.date).getDay() + 6) % 7;
    totals[weekdayIndex].total += item.count;
  }
  return totals;
}

export function maxCount(counts: Array<{ count?: number; total?: number }>) {
  return Math.max(1, ...counts.map((item) => item.count ?? item.total ?? 0));
}

