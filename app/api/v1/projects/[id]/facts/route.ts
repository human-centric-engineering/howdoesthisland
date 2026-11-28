/**
 * The facts a project's reviews read (t-109, `.context/app/coaching.md`).
 *
 * GET /api/v1/projects/{id}/facts — the saved facts in reach of a review in
 *   this project: its own, then those kept for every project, then those
 *   kept for every review, each group newest first.
 *
 * Facts are saved by the coach (t-110) once the writer accepts one; there is
 * no route that creates one.
 *
 * Authentication: a browser session, or an API key with the `projects` scope.
 *
 * Errors:
 * - 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (scope).
 * - 404 `NOT_FOUND` — no such project in this workspace. Another workspace's
 *   id reads the same.
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { successResponse } from '@/lib/api/responses';
import { validateQueryParams } from '@/lib/api/validation';
import { projectsRoute } from '@/lib/app/projects/route-auth';
import { listProjectFacts } from '@/lib/app/coaching/facts';
import { projectIdParamSchema } from '@/lib/app/projects/validations';

type Params = { id: string };

export const GET = withAuth<Params>(async (_request: NextRequest, _session, { params }) => {
  const { id } = validateQueryParams(new URLSearchParams(await params), projectIdParamSchema);
  return successResponse(await listProjectFacts(id));
}, projectsRoute<Params>());
