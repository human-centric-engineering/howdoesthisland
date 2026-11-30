/**
 * GET /api/v1/admin/insights/workspaces/{orgId} — one workspace over the range: reviews by kind, way in and how they ended, rewrites, comparisons, batches, shares, the counted actions, each week's activity and mean score, and the score lift by project (t-124, `.context/app/insights.md`).
 *
 * Query: `from` and `to`, UTC days, both included; the last 30 days by
 * default, at most 366. Read from the facts and counts, so a period's
 * figures stay after the workspace's own purge. Exact counts: nothing is
 * hidden within one workspace. No person and no content: only counts,
 * kinds, days, scores and the names of the workspace and its projects.
 * Reading a review still means asking for support access.
 *
 * Authentication: a platform admin (session, or an `admin` API key). An org
 * admin is refused, for their own workspace too.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — an org id that is not one, a day that is not a real `YYYY-MM-DD`, `to` before `from`, or a range past 366 days.
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin).
 * - 404 `NOT_FOUND` — no such workspace, or the install org (which is not one).
 */
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { withAdminAuth } from '@/lib/auth/guards';
import { readWorkspace, resolveRange } from '@/lib/app/insights/read';
import { insightsWorkspaceParamsSchema } from '@/lib/app/insights/params';
import { INSIGHTS_WORKSPACE_OWNERSHIP } from '@/lib/app/insights/route-auth';
import { insightsQuerySchema } from '@/lib/app/insights/wire';

export const GET = withAdminAuth<{ orgId: string }>(async (request, _session, { params }) => {
  const { orgId } = validateQueryParams(
    new URLSearchParams(await params),
    insightsWorkspaceParamsSchema
  );
  const query = validateQueryParams(new URL(request.url).searchParams, insightsQuerySchema);
  return successResponse(await readWorkspace(orgId, resolveRange(query)));
}, INSIGHTS_WORKSPACE_OWNERSHIP);
