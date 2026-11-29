/**
 * GET /api/v1/feedback/{id}/context — what the HowDoesThisLand team would see
 * of one of the writer's reports (t-118), so they can look before agreeing.
 *
 * Built by the same code as the team's view (`lib/app/feedback/context.ts`)
 * and under the same rules, bar the agreement itself: answered whether or not
 * they have agreed yet. `{ state: 'shown', context }`, or `{ state:
 * 'refused', reason }` when the team could not see it whatever they agreed
 * (`writer_left`, `nothing_left`).
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors:
 * - 401; 403 `FORBIDDEN` for an API key.
 * - 404 `NOT_FOUND` — no such report of the caller's (another writer's reads
 *   the same), or a malformed id.
 */
import type { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { reportContext } from '@/lib/app/feedback/context';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import { feedbackParamSchema } from '@/lib/app/feedback/wire';

type Params = { id: string };

export const GET = withAuth<Params>(async (_request: NextRequest, session, { params }) => {
  refuseApiKey(session);
  // A malformed id identifies nothing, so it reads as not found (the registry's 404).
  const parsed = feedbackParamSchema.safeParse(await params);
  if (!parsed.success) throw new NotFoundError('Feedback not found');
  return successResponse(
    await reportContext(parsed.data.id, { requireGrant: false, forUserId: session.user.id })
  );
}, FEEDBACK_OWNERSHIP);
