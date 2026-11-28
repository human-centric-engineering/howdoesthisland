/**
 * One saved fact, as a project's page reaches it (t-109).
 *
 * PATCH  /api/v1/projects/{id}/facts/{factId} — change its `statement`, its
 *   `reach`, or both. `reach` is `project` (this project's reviews: the fact
 *   becomes this project's own, whichever project it came from), `projects`
 *   (a review in any project) or `workspace` (every review, in a project or
 *   not).
 * DELETE /api/v1/projects/{id}/facts/{factId} — delete it, for every review
 *   that read it.
 *
 * Only a fact in reach of this project: another project's own, or another
 * workspace's, is 404.
 *
 * Authentication: a browser session, or an API key with the `projects` scope.
 *
 * Errors:
 * - 400 `VALIDATION_ERROR` — PATCH: neither field given, an empty or too
 *   long statement, or an unknown reach.
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (scope).
 * - 404 `NOT_FOUND` — no such project in this workspace, or no such fact in
 *   its reach.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams, validateRequestBody } from '@/lib/api/validation';
import { projectsRoute } from '@/lib/app/projects/route-auth';
import { deleteFact, updateFact } from '@/lib/app/coaching/facts';
import { factParamSchema, updateFactSchema } from '@/lib/app/coaching/wire';

type Params = { id: string; factId: string };

async function idsOf(params: Promise<Params>) {
  return validateQueryParams(new URLSearchParams(await params), factParamSchema);
}

export const PATCH = withAuth<Params>(async (request: NextRequest, _session, { params }) => {
  const { id, factId } = await idsOf(params);
  const body = await validateRequestBody(request, updateFactSchema);
  return successResponse(await updateFact(id, factId, body));
}, projectsRoute<Params>());

export const DELETE = withAuth<Params>(async (_request: NextRequest, _session, { params }) => {
  const { id, factId } = await idsOf(params);
  return successResponse(await deleteFact(id, factId));
}, projectsRoute<Params>());
