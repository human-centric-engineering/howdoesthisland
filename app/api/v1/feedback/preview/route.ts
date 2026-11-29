/**
 * GET /api/v1/feedback/preview — what the HowDoesThisLand team would see of
 * a report not sent yet (t-118), so the writer can look before agreeing.
 *
 * Either what a note sent as written would be about (`kind`, `assessmentId?`,
 * `rewriteId?`, `section?`, `item?`), or `conversationId` alone: the writer's
 * own feedback conversation, which holds what the note is about. Built by
 * the same code as the team's view (`lib/app/feedback/context.ts`). Answers
 * `{ state: 'shown', context }`, or `{ state: 'refused', reason:
 * 'nothing_left' }` when there is nothing to share. Nothing is stored.
 *
 * Authentication: a browser session. An API key is refused.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — a query outside the schema.
 * - 401; 403 `FORBIDDEN` for an API key.
 * - 404 `NOT_FOUND` — a review not in the workspace the caller is acting in,
 *   a rewrite not of it, or a conversation not theirs with the listener.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { previewContext } from '@/lib/app/feedback/context';
import { FEEDBACK_OWNERSHIP, refuseApiKey } from '@/lib/app/feedback/route-auth';
import { feedbackPreviewQuerySchema } from '@/lib/app/feedback/wire';

export const GET = withAuth(async (request: NextRequest, session) => {
  refuseApiKey(session);
  const query = validateQueryParams(new URL(request.url).searchParams, feedbackPreviewQuerySchema);
  return successResponse(await previewContext(session.user.id, query));
}, FEEDBACK_OWNERSHIP);
