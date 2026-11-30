/**
 * Tests du formatage des dates en français.
 */
import { describe, expect, it } from 'vitest';
import {
  addDaysValue,
  daysFromToday,
  firstNameOf,
  formatDate,
  formatMonth,
  formatRelativeDay,
  parseDate,
} from './dates';

const NOW = new Date(2026, 10, 30, 15, 0); // 30 novembre 2026, 15 h

describe('dates', () => {
  it('reads date-only values in local time', () => {
    const date = parseDate('2026-11-27');
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 10, 27]);
  });

  it('formats days and months in French', () => {
    expect(formatDate('2026-11-27')).toBe('27 novembre 2026');
    expect(formatMonth('2025-03')).toBe('mars 2025');
  });

  it('computes relative days', () => {
    expect(daysFromToday('2026-11-29', NOW)).toBe(-1);
    expect(formatRelativeDay('2026-11-29', NOW)).toBe('hier');
    expect(formatRelativeDay('2026-12-03', NOW)).toBe('dans 3 jours');
    expect(formatRelativeDay('2026-11-16', NOW)).toBe('il y a 2 semaines');
  });

  it('adds days across months', () => {
    expect(addDaysValue('2026-11-28', 7)).toBe('2026-12-05');
  });

  it('extracts the first name', () => {
    expect(firstNameOf('  Alex Martin ')).toBe('Alex');
  });
});
