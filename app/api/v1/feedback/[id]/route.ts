/**
 * One of the writer's feedback reports (t-114).
 *
 * PATCH /api/v1/feedback/{id} — `{ contextAccess }`: grant or withdraw the
 *   HowDoesThisLand team's access to what it is about: its review with the
 *   copy, the rewrite, and its conversation (t-118). Nothing else about a sent
 *   report changes. Setting what is already set changes nothing.
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — no `contextAccess`, or any other field.
 * - 401 `UNAUTHORIZED`; 403 `FORBIDDEN` for an API key.
 * - 404 `NOT_FOUND` — no such report of the caller's (another writer's reads
 *   the same).
 * - 409 `NOTHING_TO_SHARE` — granting access on a report with no review that
 *   still exists and no conversation.
 * - 409 `NOT_IN_REVIEW_WORKSPACE` — granting access on a report that names a
 *   review while acting in another workspace than the report's: it is that
 *   workspace's review, so it is granted from there (which needs the writer
 *   still to be a member). A report with only a conversation is granted from
 *   anywhere, and withdrawing works from anywhere.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams, validateRequestBody } from '@/lib/api/validation';
import { setContextAccess } from '@/lib/app/feedback/reports';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import { feedbackParamSchema, updateFeedbackSchema } from '@/lib/app/feedback/wire';

type Params = { id: string };

export const PATCH = withAuth<Params>(async (request: NextRequest, session, { params }) => {
  refuseApiKey(session);
  const { id } = validateQueryParams(new URLSearchParams(await params), feedbackParamSchema);
  const body = await validateRequestBody(request, updateFeedbackSchema);
  return successResponse(await setContextAccess(session.user.id, id, body));
}, FEEDBACK_OWNERSHIP);
