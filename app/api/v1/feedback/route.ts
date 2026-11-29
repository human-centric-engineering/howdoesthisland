/**
 * A writer's feedback (t-114, `.context/app/feedback.md`).
 *
 * POST /api/v1/feedback — send a report: `{ kind, message, assessmentId?,
 *   rewriteId?, section?, item?, contextAccess? }`. A report about a review
 *   names it (it must be in the workspace the caller is acting in); one about
 *   a rewrite names both. The HowDoesThisLand team may see the review, its
 *   copy and the rewrite only if `contextAccess` is `true` (t-118); it is off
 *   unless given, and needs a review. Free: no CopyCredits.
 * GET  /api/v1/feedback — the caller's own reports, from any workspace,
 *   newest first (at most `MAX_LISTED_REPORTS`).
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — an unknown kind, an empty or over-long message,
 *   an unknown section, a malformed item, or a rewrite, section, item or
 *   `contextAccess` without an `assessmentId`; a `review` or `rewrite` report
 *   with no `assessmentId`, a `rewrite` one with no `rewriteId`, or a
 *   `rewriteId` on any other kind.
 * - 401 `UNAUTHORIZED`; 403 `FORBIDDEN` for an API key.
 * - 403 `ACCOUNT_BEING_DELETED` — POST: the writer's erasure has been asked
 *   for (the write takes their erasure lock, so it cannot slip in behind it).
 * - 404 `NOT_FOUND` — no such review in this workspace, or the rewrite is
 *   not one of its.
 * - 429 `RATE_LIMIT_EXCEEDED` — POST: over `FEEDBACK_REPORTS_PER_HOUR`
 *   attempts from this writer. Attempts, not stored reports: one refused for
 *   its review counts too, so the cap bounds what a client can send.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateRequestBody } from '@/lib/api/validation';
import { getRouteLogger } from '@/lib/api/context';
import { createRateLimitResponse } from '@/lib/security/rate-limit';
import { feedbackLimiter } from '@/lib/app/feedback/limiter';
import { createFeedback, listOwnFeedback } from '@/lib/app/feedback/reports';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import { createFeedbackSchema } from '@/lib/app/feedback/wire';

export const POST = withAuth(async (request: NextRequest, session) => {
  refuseApiKey(session);
  const body = await validateRequestBody(request, createFeedbackSchema);
  const limit = feedbackLimiter.check(`user:${session.user.id}`);
  if (!limit.success) return createRateLimitResponse(limit);
  const report = await createFeedback(session.user.id, body);
  const log = await getRouteLogger(request);
  // Never the message: it is the writer's words.
  log.info('Feedback received', { reportId: report.id, kind: report.kind });
  return successResponse(report, undefined, { status: 201 });
}, FEEDBACK_OWNERSHIP);

export const GET = withAuth(async (_request: NextRequest, session) => {
  refuseApiKey(session);
  return successResponse(await listOwnFeedback(session.user.id));
}, FEEDBACK_OWNERSHIP);
