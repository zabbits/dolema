import { describe, expect, it } from 'vitest';

import { addDays, formatLocalDate, recentRange } from './date';

describe('date helpers', () => {
  it('formats a browser-local date key without UTC conversion', () => {
    expect(formatLocalDate(new Date(2026, 5, 3, 23, 30))).toBe('2026-06-03');
  });

  it('adds days across month boundaries', () => {
    expect(addDays('2026-06-01', -1)).toBe('2026-05-31');
    expect(addDays('2026-06-30', 1)).toBe('2026-07-01');
  });

  it('builds a recent range ending on the provided date', () => {
    expect(recentRange(3, '2026-06-03')).toEqual({
      from: '2026-06-01',
      to: '2026-06-03',
    });
  });
});

