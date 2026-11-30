/**
 * GET /api/v1/admin/insights/funnel — the activation funnel of the workspaces made in the range: how many have reached each step by now, and the median hours from sign-up to it (t-122, `.context/app/insights.md`).
 *
 * Query: `from` and `to`, UTC days, both included; the last 30 days by
 * default, at most 366. Counts of 1 to 4 read `"<5"`. No person and no
 * content: only counts, kinds, days, scores and model versions.
 *
 * Authentication: a platform admin (session, or an `admin` API key).
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — a day that is not a real `YYYY-MM-DD`, `to` before `from`, or a range past 366 days.
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin; an org admin is refused).
 */
import { withAdminAuth } from '@/lib/auth/guards';
import { readFunnel } from '@/lib/app/insights/read';
import { INSIGHTS_OWNERSHIP, insightsHandler } from '@/lib/app/insights/route-auth';

export const GET = withAdminAuth(insightsHandler(readFunnel), INSIGHTS_OWNERSHIP);
