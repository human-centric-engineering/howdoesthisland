/**
 * GET /api/v1/admin/feedback/{id} — one report as the inbox shows it (t-119),
 * for the page that shows what it is about. Never the review's content.
 *
 * PATCH /api/v1/admin/feedback/{id} — move a report's status (t-117).
 *
 * `{ status, note? }`: `new`, `triaged`, `actioned` or `wont_do`, in any
 * order. A `note` replaces the team's note on it, `null` or an empty one
 * clears it, and leaving it out keeps it. Its date moves only with the
 * status. Answers the report as the inbox shows it.
 *
 * `If-Match` is required: the report's `version` as the inbox read it
 * (`lib/api/record-version.ts`). A report that has changed since (another
 * admin's save, or erasure scrubbing the note) is refused, writing nothing.
 *
 * Authentication: a platform admin (session, or an `admin` API key).
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — a body outside the schema.
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin; an org admin is refused).
 * - 404 `NOT_FOUND` — no such report.
 * - 412 `STALE_RECORD` — the report changed since it was read; reload it.
 * - 428 — no `If-Match`, or `*`.
 */
import type { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';
import { successResponse } from '@/lib/api/responses';
import { requireIfMatch } from '@/lib/api/record-version';
import { validateRequestBody } from '@/lib/api/validation';
import { withAdminAuth } from '@/lib/auth/guards';
import { getInboxReport, setInboxStatus } from '@/lib/app/feedback/admin';
import { FEEDBACK_INBOX_OWNERSHIP } from '@/lib/app/feedback/route-auth';
import { feedbackParamSchema, updateFeedbackStatusSchema } from '@/lib/app/feedback/wire';

export const GET = withAdminAuth<{ id: string }>(async (_request, _session, { params }) => {
  const parsed = feedbackParamSchema.safeParse(await params);
  if (!parsed.success) throw new NotFoundError('Feedback not found');
  return successResponse(await getInboxReport(parsed.data.id));
}, FEEDBACK_INBOX_OWNERSHIP);

export const PATCH = withAdminAuth<{ id: string }>(
  async (request: NextRequest, _session, { params }) => {
    const parsed = feedbackParamSchema.safeParse(await params);
    if (!parsed.success) throw new NotFoundError('Feedback not found');
    const loadedAt = requireIfMatch(request);
    const body = await validateRequestBody(request, updateFeedbackStatusSchema);
    return successResponse(await setInboxStatus(parsed.data.id, body, loadedAt));
  },
  FEEDBACK_INBOX_OWNERSHIP
);
