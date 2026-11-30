/**
 * Tests: the Insights page's date range (t-123): reading it from the URL,
 * setting aside one the API would refuse, writing it back, the presets and
 * the formats.
 *
 * @see components/app/admin/insights/range.ts
 */
import { describe, expect, it } from 'vitest';
import {
  daysBefore,
  formatDay,
  formatHours,
  formatShortDay,
  presetRange,
  rangeFrom,
  rangeQuery,
  spanDays,
} from '@/components/app/admin/insights/range';

const NOW = new Date('2026-11-30T15:00:00.000Z');

describe('rangeFrom', () => {
  it('takes no range as the API default', () => {
    expect(rangeFrom({}, NOW)).toEqual({ query: {}, problem: null });
  });

  it('takes a range the API would, first values of repeated keys, trimmed', () => {
    expect(rangeFrom({ from: [' 2026-11-01 ', '2025-01-01'], to: '2026-11-30' }, NOW)).toEqual({
      query: { from: '2026-11-01', to: '2026-11-30' },
      problem: null,
    });
    expect(rangeFrom({ from: '2026-11-01' }, NOW).problem).toBeNull();
  });

  it.each([
    ['a day that is not real', { from: '2026-13-01' }, 'A day is a real YYYY-MM-DD date'],
    [
      'the last day first',
      { from: '2026-11-30', to: '2026-11-01' },
      'The last day comes on or after the first',
    ],
    [
      'a first day after today, alone',
      { from: '2026-12-01' },
      'The last day comes on or after the first',
    ],
    ['more than 366 days', { from: '2025-11-29', to: '2026-11-30' }, 'A range is at most 366 days'],
  ])('sets aside %s for the default, and says why', (_label, params, problem) => {
    expect(rangeFrom(params, NOW)).toEqual({ query: {}, problem });
  });

  it('takes 366 days, both ends included', () => {
    expect(rangeFrom({ from: '2025-12-01', to: '2026-12-01' }, NOW).problem).toBeNull();
  });
});

describe('writing and presets', () => {
  it('writes a range as a query string, and none as nothing', () => {
    expect(rangeQuery({ from: '2026-11-01', to: '2026-11-30' })).toBe(
      '?from=2026-11-01&to=2026-11-30'
    );
    expect(rangeQuery({})).toBe('');
  });

  it('makes a preset of the last N days, today included', () => {
    expect(presetRange(7, NOW)).toEqual({ from: '2026-11-24', to: '2026-11-30' });
    expect(spanDays('2026-11-24', '2026-11-30')).toBe(7);
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
  });
});

describe('formats', () => {
  it('reads hours as minutes, hours or days', () => {
    expect(formatHours(0.5)).toBe('30 min');
    expect(formatHours(3.46)).toBe('3.5 h');
    expect(formatHours(72)).toBe('3 days');
    // Rounded before the unit is chosen.
    expect(formatHours(0.996)).toBe('1 h');
    expect(formatHours(47.97)).toBe('2 days');
  });

  it('reads a day in UTC', () => {
    expect(formatDay('2026-11-30')).toBe('30 Nov 2026');
    expect(formatShortDay('2026-01-01')).toBe('1 Jan');
  });
});
