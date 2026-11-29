/**
 * A turn of a feedback conversation (t-116, `.context/app/feedback.md`).
 *
 * POST /api/v1/feedback/conversation — `{ draft }` starts one: the draft is
 *   what `POST /api/v1/feedback` takes, its note becomes the writer's first
 *   message, and the review it names must be in the workspace the writer is
 *   acting in. `{ conversationId, message }` takes the next turn. Answers an
 *   SSE stream of chat events; the listener's proposed summary arrives as a
 *   `capability_result` from `propose_feedback_summary`, and ends the turn.
 *
 * **Run as the install org.** The listener is the platform's, so the
 * conversation, its messages and its cost rows land in the install org and
 * never on the writer's workspace or CopyCredits. That makes a writer's
 * request run in an org they need not belong to, so nothing the request
 * carries picks the org, the agent or what the note is about: the agent is
 * pinned here, the org is the install org, and a later turn takes the
 * conversation's own context, not the request's.
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors, before the stream starts:
 * - 400 `VALIDATION_ERROR` — a malformed draft or turn.
 * - 401; 403 for an API key; 403 `ACCOUNT_BEING_DELETED` once the writer's
 *   erasure has been asked for.
 * - 404 `NOT_FOUND` — no such review in this workspace, or no such open
 *   conversation of the writer's with the listener: one that has made its
 *   report, or was archived when the writer started another, takes no turns.
 * - 409 `FEEDBACK_TURN_CAP` — the writer has taken `FEEDBACK_TURN_CAP` turns.
 * - 409 `FEEDBACK_ALREADY_SENT` — the conversation already made its report
 *   (it is archived when it does, so this holds if that archive failed).
 * - 429 — the per-user chat limit, or the listener's own rate.
 * - 503 `FEEDBACK_LISTENER_UNAVAILABLE` — the listener is not set up, or is
 *   switched off.
 *
 * In the stream, the listener's budget refusals arrive as `error` events
 * (`budget_exceeded`, `org_budget_exceeded`, `global_budget_exceeded`) or
 * `budget_exceeded_per_turn`. On any of these the dialog offers to send the
 * note as written.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { sseResponse } from '@/lib/api/sse';
import { errorResponse } from '@/lib/api/responses';
import { validateRequestBody } from '@/lib/api/validation';
import { getRouteLogger } from '@/lib/api/context';
import { NotFoundError } from '@/lib/api/errors';
import { getRequestId, getVisitorId } from '@/lib/logging/context';
import {
  agentChatLimiter,
  consumerChatLimiter,
  createRateLimitResponse,
} from '@/lib/security/rate-limit';
import { streamChat } from '@/lib/orchestration/chat';
import { requireOrgId } from '@/lib/tenancy/context';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import { assertTargetInWorkspace } from '@/lib/app/feedback/reports';
import { FEEDBACK_DRAFT_CONTEXT, FEEDBACK_LISTENER_SLUG } from '@/lib/app/feedback/listener';
import {
  archiveListenerConversations,
  asPlatform,
  assertNotBeingErased,
  encodeAbout,
  findListener,
  findListenerConversation,
  hasReport,
  turnsLeft,
} from '@/lib/app/feedback/conversation';
import { FEEDBACK_TURN_CAP, feedbackTurnSchema } from '@/lib/app/feedback/wire';

export const POST = withAuth(async (request: NextRequest, session) => {
  refuseApiKey(session);
  const userId = session.user.id;
  // The consumer chat route's per-user limit, keyed the same way, so the two
  // surfaces share one bucket.
  const userLimit = consumerChatLimiter.check(userId);
  if (!userLimit.success) return createRateLimitResponse(userLimit);

  const body = await validateRequestBody(request, feedbackTurnSchema);
  await assertNotBeingErased(userId);
  // Checked in the writer's own workspace, before leaving it: the listener
  // is never asked about a review the writer could not send a report on.
  if ('draft' in body && body.draft.assessmentId) {
    await assertTargetInWorkspace(requireOrgId(), body.draft.assessmentId, body.draft.rewriteId);
  }
  const log = await getRouteLogger(request);
  const requestId = await getRequestId();
  const visitorId = await getVisitorId();

  return asPlatform(async () => {
    const listener = await findListener();
    if (!listener) {
      log.warn('Feedback listener unavailable', { slug: FEEDBACK_LISTENER_SLUG });
      return errorResponse('The feedback conversation is not available just now.', {
        code: 'FEEDBACK_LISTENER_UNAVAILABLE',
        status: 503,
      });
    }
    const agentLimit = agentChatLimiter.check(`${listener.id}:${userId}`, listener.rateLimitRpm);
    if (!agentLimit.success) return createRateLimitResponse(agentLimit);

    let turn: { message: string; contextId: string; conversationId?: string };
    if ('draft' in body) {
      // One open conversation per writer: the earlier ones would otherwise
      // count against the install org's per-user cap for good.
      await archiveListenerConversations(userId, listener.id);
      turn = { message: body.draft.message, contextId: encodeAbout(body.draft) };
    } else {
      const conversation = await findListenerConversation(userId, listener.id, body.conversationId);
      if (!conversation) throw new NotFoundError('Conversation not found');
      if (await hasReport(conversation.id)) {
        return errorResponse('This conversation’s feedback has already been sent', {
          code: 'FEEDBACK_ALREADY_SENT',
          status: 409,
        });
      }
      if (!turnsLeft(conversation)) {
        return errorResponse(`This conversation has reached its ${FEEDBACK_TURN_CAP} turns.`, {
          code: 'FEEDBACK_TURN_CAP',
          status: 409,
        });
      }
      turn = {
        message: body.message,
        contextId: conversation.contextId,
        conversationId: conversation.id,
      };
    }

    // Never the words: they are the writer's.
    log.info('Feedback conversation turn', {
      conversationId: turn.conversationId ?? null,
      starting: turn.conversationId === undefined,
    });

    const events = streamChat({
      message: turn.message,
      agentSlug: FEEDBACK_LISTENER_SLUG,
      userId,
      ...(turn.conversationId ? { conversationId: turn.conversationId } : {}),
      contextType: FEEDBACK_DRAFT_CONTEXT,
      contextId: turn.contextId,
      requestId,
      visitorId,
      signal: request.signal,
    });
    // Built inside the install org's scope: the stream's work runs in the
    // context it was started in, as the embed route's does.
    return sseResponse(events, { signal: request.signal });
  });
}, FEEDBACK_OWNERSHIP);
