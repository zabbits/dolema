import { describe, expect, it } from 'vitest';

import {
  buildMonthGrid,
  calculateMonthStats,
  currentMonthKey,
  formatMonthTitle,
  monthRange,
  shiftMonth,
  weekdayStats,
} from './calendar';
import { CountResponse } from './api';

describe('calendar helpers', () => {
  it('builds month ranges and labels', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(formatMonthTitle('2026-06')).toBe('2026年6月');
  });

  it('shifts month keys without UTC conversion', () => {
    expect(currentMonthKey(new Date(2026, 5, 3))).toBe('2026-06');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('builds a Monday-first calendar grid with outside days', () => {
    const grid = buildMonthGrid('2026-06', [], '2026-06-03');

    expect(grid).toHaveLength(35);
    expect(grid[0]).toMatchObject({ date: '2026-06-01', inMonth: true });
    expect(grid[2]).toMatchObject({ date: '2026-06-03', isToday: true });
    expect(grid[34]).toMatchObject({ date: '2026-07-05', inMonth: false });
  });

  it('calculates monthly summary stats', () => {
    const counts = records([
      ['2026-06-01', 2],
      ['2026-06-02', 3],
      ['2026-06-03', 0],
      ['2026-06-04', 8],
      ['2026-06-05', 1],
    ]);

    expect(calculateMonthStats(counts)).toMatchObject({
      total: 14,
      activeDays: 4,
      average: 2.8,
      bestDay: { date: '2026-06-04', count: 8 },
      longestStreak: 2,
    });
  });

  it('groups totals by weekday from Monday to Sunday', () => {
    const stats = weekdayStats(
      records([
        ['2026-06-01', 2],
        ['2026-06-02', 3],
        ['2026-06-07', 5],
      ]),
    );

    expect(stats.map((item) => item.label)).toEqual(['一', '二', '三', '四', '五', '六', '日']);
    expect(stats.map((item) => item.total)).toEqual([2, 3, 0, 0, 0, 0, 5]);
  });
});

function records(entries: Array<[string, number]>): CountResponse[] {
  return entries.map(([date, count]) => ({
    date,
    count,
    updated_at: count ? `${date}T08:00:00Z` : null,
  }));
}

