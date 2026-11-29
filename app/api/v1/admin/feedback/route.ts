/**
 * GET /api/v1/admin/feedback — the feedback inbox (t-117).
 *
 * Every writer's reports, newest first, each with what it is about (the
 * review's framework version, its section and item, the workspace by name, a
 * review since deleted as unavailable), whether the writer lets the team look
 * at the review, its conversation and its status. Never the review's content.
 * Filters: `kind`, `status`, `frameworkVersionId`, `section`, `from` and `to`
 * (UTC days, both included) and `q` (the writer's words or the summary). At
 * most 200, with `truncated` when more match. Answers every framework version
 * too, for the filter.
 *
 * Authentication: a platform admin (session, or an `admin` API key).
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — a filter outside the schema.
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin; an org admin is refused).
 */
import type { NextRequest } from 'next/server';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { withAdminAuth } from '@/lib/auth/guards';
import { listInbox } from '@/lib/app/feedback/admin';
import { FEEDBACK_INBOX_OWNERSHIP } from '@/lib/app/feedback/route-auth';
import { adminFeedbackQuerySchema } from '@/lib/app/feedback/wire';

export const GET = withAdminAuth(async (request: NextRequest) => {
  const query = validateQueryParams(new URL(request.url).searchParams, adminFeedbackQuerySchema);
  return successResponse(await listInbox({ ...query, q: query.q || undefined }));
}, FEEDBACK_INBOX_OWNERSHIP);
