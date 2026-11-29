/**
 * PUT /api/v1/admin/feedback/{id}/calibration — mark a report as a
 * calibration candidate, or change the note on one (t-119).
 * DELETE /api/v1/admin/feedback/{id}/calibration — take it off.
 *
 * `PUT { note }`: what the judges should have said, in the team's own words.
 * Allowed only while the team can see the review the report names: the
 * writer's agreement stands, they are still in its workspace, and the review
 * is there with its report. The review is read to check that, never stored.
 * `DELETE` is always allowed, so a mark on a review the writer has since
 * withdrawn can be cleared. Both answer the report as the inbox shows it.
 *
 * A candidate becomes a calibration case only through a reviewed PR that
 * writes the case by hand (`.context/app/calibration.md`).
 *
 * `If-Match` is required: the report's `version` as it was read.
 *
 * Authentication: a platform admin (session, or an `admin` API key).
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — a body outside the schema (PUT).
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (not a platform admin; an org admin is refused).
 * - 404 `NOT_FOUND` — no such report.
 * - 409 `REVIEW_NOT_SHARED` — the team cannot see its review (PUT).
 * - 412 `STALE_RECORD` — the report changed since it was read; reload it.
 * - 428 — no `If-Match`, or `*`.
 */
import type { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';
import { getRouteLogger } from '@/lib/api/context';
import { successResponse } from '@/lib/api/responses';
import { requireIfMatch } from '@/lib/api/record-version';
import { validateRequestBody } from '@/lib/api/validation';
import { withAdminAuth } from '@/lib/auth/guards';
import { markCandidate, unmarkCandidate } from '@/lib/app/feedback/admin';
import { FEEDBACK_CANDIDATE_OWNERSHIP } from '@/lib/app/feedback/route-auth';
import { feedbackParamSchema, markCandidateSchema } from '@/lib/app/feedback/wire';

export const PUT = withAdminAuth<{ id: string }>(
  async (request: NextRequest, session, { params }) => {
    const parsed = feedbackParamSchema.safeParse(await params);
    if (!parsed.success) throw new NotFoundError('Feedback not found');
    const loadedAt = requireIfMatch(request);
    const body = await validateRequestBody(request, markCandidateSchema);
    const report = await markCandidate(parsed.data.id, body, loadedAt);
    const log = await getRouteLogger(request);
    log.info('Feedback marked as a calibration candidate', {
      adminUserId: session.user.id,
      reportId: parsed.data.id,
    });
    return successResponse(report);
  },
  FEEDBACK_CANDIDATE_OWNERSHIP
);

export const DELETE = withAdminAuth<{ id: string }>(
  async (request: NextRequest, session, { params }) => {
    const parsed = feedbackParamSchema.safeParse(await params);
    if (!parsed.success) throw new NotFoundError('Feedback not found');
    const loadedAt = requireIfMatch(request);
    const report = await unmarkCandidate(parsed.data.id, loadedAt);
    const log = await getRouteLogger(request);
    log.info('Feedback taken off the calibration candidates', {
      adminUserId: session.user.id,
      reportId: parsed.data.id,
    });
    return successResponse(report);
  },
  FEEDBACK_CANDIDATE_OWNERSHIP
);
