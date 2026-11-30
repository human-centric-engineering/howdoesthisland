/**
 * The Insights page's date range (t-123), shared by the server page and the
 * client form: reading it from the URL, writing it back to one, and the
 * presets. Client-safe, and not a client module, so the page can call it.
 *
 * The URL carries `from` and `to` as the API takes them (UTC days, both
 * included), so one navigation re-reads every section at once.
 */
import {
  DEFAULT_RANGE_DAYS,
  MAX_RANGE_DAYS,
  insightsQuerySchema,
  type InsightsQuery,
} from '@/lib/app/insights/wire';

export type SearchParams = Record<string, string | string[] | undefined>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today, `YYYY-MM-DD`, as a UTC day. */
export const todayKey = (now = new Date()): string => now.toISOString().slice(0, 10);

/** The day `days` days before `day`. */
export function daysBefore(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

/** How many days a range covers, both ends included. */
export function spanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/** The range the URL asks for, or none (the API's default), with why it was not taken. */
export interface RangeFromUrl {
  query: InsightsQuery;
  /** Why the URL's range was set aside for the default, or `null`. */
  problem: string | null;
}

/**
 * The range the URL carries. One the API would refuse (a day that isn't
 * real, the last before the first, longer than {@link MAX_RANGE_DAYS} days)
 * is set aside for the default and said why, rather than failing the page.
 */
export function rangeFrom(params: SearchParams, now = new Date()): RangeFromUrl {
  const one = (key: string) => {
    const raw = params[key];
    const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    return value ? value : undefined;
  };
  const asked = { from: one('from'), to: one('to') };
  if (!asked.from && !asked.to) return { query: {}, problem: null };

  const parsed = insightsQuerySchema.safeParse(asked);
  const set = (problem: string): RangeFromUrl => ({ query: {}, problem });
  if (!parsed.success) {
    return set(parsed.error.issues[0]?.message ?? 'That range could not be read');
  }
  const to = parsed.data.to ?? todayKey(now);
  const from = parsed.data.from ?? daysBefore(to, DEFAULT_RANGE_DAYS - 1);
  if (from > to) return set('The last day comes on or after the first');
  if (spanDays(from, to) > MAX_RANGE_DAYS) return set(`A range is at most ${MAX_RANGE_DAYS} days`);
  return { query: parsed.data, problem: null };
}

/** The query string for a range: `?from=…&to=…`, or empty for the default. */
export function rangeQuery(query: InsightsQuery): string {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The quick ranges the form offers: the last N days, today included. */
export const RANGE_PRESETS = [7, 30, 90, 365] as const;

/** A preset as a range: the last `days` days, ending today. */
export function presetRange(days: number, now = new Date()): { from: string; to: string } {
  const to = todayKey(now);
  return { from: daysBefore(to, days - 1), to };
}

/** Hours as a person reads them: minutes under an hour, hours under two days, else days. */
export function formatHours(hours: number): string {
  // Rounded before the unit is chosen, so 0.996 h is "1 h", not "60 min".
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return `${minutes} min`;
  const tenthsOfHours = Math.round(hours * 10) / 10;
  if (tenthsOfHours < 48) return `${tenthsOfHours} h`;
  return `${Math.round((hours / 24) * 10) / 10} days`;
}

/** A `YYYY-MM-DD` day as "30 Nov 2026". */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** A `YYYY-MM-DD` day as "30 Nov", for an axis. */
export function formatShortDay(day: string): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
