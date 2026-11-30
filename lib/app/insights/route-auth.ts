/**
 * What every Insights route shares (t-122): its guard options, and the
 * handler that reads the range and answers one section.
 *
 * Each route is `withAdminAuth(insightsHandler(read…), INSIGHTS_OWNERSHIP)`:
 * a platform admin only, so an org admin who is not one is refused.
 */
import type { NextRequest } from 'next/server';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { resolveRange, type ResolvedRange } from '@/lib/app/insights/read';
import { insightsQuerySchema } from '@/lib/app/insights/wire';

/** The Insights routes' guard options: platform admins, figures across every workspace. */
export const INSIGHTS_OWNERSHIP = {
  // Ownership: no ownership decision — a vendor surface, platform admin only. See RouteOwnership in lib/auth/guards.ts.
  ownership: {
    decidedBy: 'nothing',
    because:
      'Insights is the HowDoesThisLand team’s read of figures across every workspace, with no person and no content in them; the guard limits it to platform admins, and an org admin is refused.',
  },
} as const;

/** The drill-down route's guard options (t-124): platform admins, one workspace's figures. */
export const INSIGHTS_WORKSPACE_OWNERSHIP = {
  // Ownership: no ownership decision — a vendor surface, platform admin only. See RouteOwnership in lib/auth/guards.ts.
  ownership: {
    decidedBy: 'nothing',
    because:
      'The HowDoesThisLand team’s read of one workspace’s figures, with no person and no content in them; the guard limits it to platform admins, and an org admin is refused, for their own workspace too.',
  },
} as const;

/** A handler that validates `from` and `to`, resolves the range and answers `read`'s figures. */
export function insightsHandler<T>(
  read: (range: ResolvedRange) => Promise<T>
): (request: NextRequest) => Promise<Response> {
  return async (request: NextRequest) => {
    const query = validateQueryParams(new URL(request.url).searchParams, insightsQuerySchema);
    return successResponse(await read(resolveRange(query)));
  };
}
