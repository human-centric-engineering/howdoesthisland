/**
 * One of the workspace's assessments (t-24).
 *
 * GET    /api/v1/assessments/{id} — the assessment, its judges, its quick scan
 *   while it runs (t-77) and, once final, its result. `?view=report` says
 *   someone is opening its report, and adds one to the workspace's count of
 *   reports opened that day once it has a result (t-121); the report page
 *   sends it.
 * DELETE /api/v1/assessments/{id} — delete it, its judge runs, its text, and
 *   its cached report PDFs (t-31).
 *
 * Authentication: a browser session, or an API key with the `assess` scope.
 * Delete works in any state: a run still going stores nothing more. Its
 * cost rows stay, as the usage record. The delete is counted (t-121): still
 * running, soon after it finished, or later.
 *
 * Errors:
 * - 401 `UNAUTHORIZED` — no session or key.
 * - 403 `FORBIDDEN` — an API key without the `assess` scope.
 * - 404 `NOT_FOUND` — no such assessment in this workspace. Another
 *   workspace's id reads the same, so an id is not confirmed to an outsider.
 * - 500 — storage would not delete the cached PDFs; the assessment is kept,
 *   so the delete can be retried.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { assessRoute } from '@/lib/app/assessments/api/route-auth';
import { getAssessment, remove } from '@/lib/app/assessments/api/service';
import {
  assessmentIdParamSchema,
  readAssessmentQuerySchema,
} from '@/lib/app/assessments/api/validations';
import { countAction } from '@/lib/app/insights/counts';

export const GET = withAuth<{ id: string }>(async (request: NextRequest, _session, { params }) => {
  const { id } = validateQueryParams(new URLSearchParams(await params), assessmentIdParamSchema);
  const { view } = validateQueryParams(request.nextUrl.searchParams, readAssessmentQuerySchema);
  const assessment = await getAssessment(id);
  if (view === 'report' && assessment.result !== null) await countAction('REPORT_OPENED');
  return successResponse(assessment);
}, assessRoute<{ id: string }>());

export const DELETE = withAuth<{ id: string }>(
  async (_request: NextRequest, _session, { params }) => {
    const { id } = validateQueryParams(new URLSearchParams(await params), assessmentIdParamSchema);
    return successResponse(await remove(id));
  },
  assessRoute<{ id: string }>()
);
