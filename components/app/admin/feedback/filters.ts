/**
 * The feedback inbox's filters (t-117), shared by the server page and the
 * client panel: which there are, reading them from the URL, and writing them
 * back to one. Client-safe, and not a client module, so the page can call it.
 */
import {
  MAX_FEEDBACK_SEARCH,
  adminFeedbackQuerySchema,
  type AdminFeedbackQuery,
} from '@/lib/app/feedback/wire';

/** The inbox's filters, in the order the form and the URL carry them. */
export const FILTER_KEYS = [
  'kind',
  'status',
  'frameworkVersionId',
  'section',
  'from',
  'to',
  'q',
  'candidate',
] as const satisfies readonly (keyof AdminFeedbackQuery)[];

export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The filters the URL carries, each read on its own: a search too long is
 * cut to fit, any other the route would refuse is dropped rather than failing
 * the page, and so is a last day before the first.
 */
export function filtersFrom(params: SearchParams): AdminFeedbackQuery {
  const filters: Partial<Record<(typeof FILTER_KEYS)[number], string>> = {};
  for (const key of FILTER_KEYS) {
    const raw = params[key];
    let value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (key === 'q' && value) value = cutSearch(value);
    if (!value) continue;
    if (adminFeedbackQuerySchema.safeParse({ [key]: value }).success) filters[key] = value;
  }
  const parsed = adminFeedbackQuerySchema.safeParse(filters);
  if (parsed.success) return parsed.data;
  // Each was valid alone, so only the order of the two days can fail.
  const { to: _dropped, ...rest } = filters;
  return adminFeedbackQuerySchema.parse(rest);
}

/**
 * A search cut to what the route accepts. The schema counts UTF-16 code units
 * (string `length`), so this does too, but cuts between characters: whole
 * code points while they fit, never half an emoji.
 */
function cutSearch(value: string): string {
  let out = '';
  for (const char of value) {
    if (out.length + char.length > MAX_FEEDBACK_SEARCH) break;
    out += char;
  }
  return out.trim();
}

/** `filters` as a URL on `base`: only those set. */
export function filterHref(base: string, filters: AdminFeedbackQuery): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}
