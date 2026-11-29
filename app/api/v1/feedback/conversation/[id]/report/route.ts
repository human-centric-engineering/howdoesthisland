/**
 * Confirm a feedback conversation's summary (t-116, `.context/app/feedback.md`).
 *
 * POST /api/v1/feedback/conversation/{id}/report — `{ summary,
 *   reviewAccess? }`: store the report the conversation was about, with the
 *   summary the writer confirmed (as the listener proposed it, or as they
 *   edited it) and the conversation linked. Answers the report, 201.
 *
 * Only the summary and review access come from the request. What the report
 * is about, and the note itself, are the conversation's: what it was started
 * with (`contextId`) and the writer's first message. Nothing is stored until
 * this is called, so a summary the writer never confirms makes no report.
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — an empty or over-long summary; review access on
 *   a note about no review.
 * - 401; 403 for an API key; 403 `ACCOUNT_BEING_DELETED`.
 * - 404 `NOT_FOUND` — no such conversation of the writer's with the listener,
 *   or the review it names is not in the workspace the writer is acting in.
 * - 409 `FEEDBACK_ALREADY_SENT` — this conversation already made its report.
 * - 429 — over `FEEDBACK_REPORTS_PER_HOUR`, shared with `POST /api/v1/feedback`.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams, validateRequestBody } from '@/lib/api/validation';
import { getRouteLogger } from '@/lib/api/context';
import { NotFoundError, ValidationError } from '@/lib/api/errors';
import { createRateLimitResponse } from '@/lib/security/rate-limit';
import { feedbackLimiter } from '@/lib/app/feedback/limiter';
import { createFeedback } from '@/lib/app/feedback/reports';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import {
  archiveListenerConversations,
  asPlatform,
  findListener,
  findListenerConversation,
  readNote,
} from '@/lib/app/feedback/conversation';
import { confirmFeedbackSchema, feedbackParamSchema } from '@/lib/app/feedback/wire';

export const POST = withAuth<{ id: string }>(async (request: NextRequest, session, { params }) => {
  refuseApiKey(session);
  const userId = session.user.id;
  const { id } = validateQueryParams(new URLSearchParams(await params), feedbackParamSchema);
  const body = await validateRequestBody(request, confirmFeedbackSchema);
  const limit = feedbackLimiter.check(`user:${userId}`);
  if (!limit.success) return createRateLimitResponse(limit);

  // Read in the install org, where the conversation is.
  const held = await asPlatform(async () => {
    // Switched off or archived since the summary was proposed is no reason to lose it.
    const listener = await findListener({ switchedOffToo: true });
    if (!listener) return null;
    const conversation = await findListenerConversation(userId, listener.id, id, {
      archivedToo: true,
    });
    if (!conversation) return null;
    const note = await readNote(userId, conversation.id);
    return note === null ? null : { conversation, note, listenerId: listener.id };
  });
  if (!held) throw new NotFoundError('Conversation not found');
  const { about } = held.conversation;
  if (body.reviewAccess && !about.assessmentId) {
    throw new ValidationError('Review access needs a review', {
      reviewAccess: ['Review access needs a review'],
    });
  }

  // Stored from the writer's workspace, as a report sent directly is: the
  // review it names is checked there again.
  const report = await createFeedback(
    userId,
    { ...about, message: held.note, reviewAccess: body.reviewAccess },
    { id: held.conversation.id, summary: body.summary }
  );
  const log = await getRouteLogger(request);
  // Its report made, the conversation takes no more turns. The report stands
  // whether or not this does.
  await asPlatform(() =>
    archiveListenerConversations(userId, held.listenerId, held.conversation.id)
  ).catch((err: unknown) => {
    log.warn('Could not archive a reported feedback conversation', {
      conversationId: held.conversation.id,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  // Never the words: they are the writer's.
  log.info('Feedback received from a conversation', {
    reportId: report.id,
    kind: report.kind,
    conversationId: held.conversation.id,
  });
  return successResponse(report, undefined, { status: 201 });
}, FEEDBACK_OWNERSHIP);
