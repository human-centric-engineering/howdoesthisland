/**
 * GET /api/v1/admin/feedback/{id}/context — what a report is about (t-118).
 *
 * The review with its copy, the rewrite, and the feedback conversation, read
 * live, only while the writer's agreement stands (`contextAccess`, owner
 * ruling 2026-11-29). Answers `{ state: 'shown', context }`, or
 * `{ state: 'refused', reason }` when the team may not see it: `not_granted`,
 * `withdrawn`, `writer_left` (no longer a member of the workspace it was
 * sent from), `writer_erased`, or `nothing_left` (the review is gone and
 * there was no conversation). A refusal is an answer, not an error, so the
 * inbox can say why. Support access is not a way round it.
 *
 * Each read is logged: the admin, the report, and which parts were shown,
 * never what they say.
 *
 * Authentication: a platform admin (session, or an `admin` API key).
 *
 * Errors:
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin; an org admin is refused).
 * - 404 `NOT_FOUND` — no such report.
 */
import type { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';
import { getRouteLogger } from '@/lib/api/context';
import { successResponse } from '@/lib/api/responses';
import { withAdminAuth } from '@/lib/auth/guards';
import { reportContext } from '@/lib/app/feedback/context';
import { FEEDBACK_CONTEXT_OWNERSHIP } from '@/lib/app/feedback/route-auth';
import { feedbackParamSchema } from '@/lib/app/feedback/wire';

export const GET = withAdminAuth<{ id: string }>(
  async (request: NextRequest, session, { params }) => {
    const parsed = feedbackParamSchema.safeParse(await params);
    if (!parsed.success) throw new NotFoundError('Feedback not found');
    const answer = await reportContext(parsed.data.id, { requireGrant: true });
    const log = await getRouteLogger(request);
    log.info('Feedback context read', {
      adminUserId: session.user.id,
      reportId: parsed.data.id,
      ...(answer.state === 'shown'
        ? {
            review: answer.context.review.state,
            rewrite: answer.context.rewrite.state,
            conversation: answer.context.conversation.state,
          }
        : { refused: answer.reason }),
    });
    return successResponse(answer);
  },
  FEEDBACK_CONTEXT_OWNERSHIP
);
