/**
 * The Insights drill-down route's path (t-124): the `[id]` segment, as the
 * route parses it and the registry declares it. Its own module so the
 * registry need not import the route's service.
 */
import { z } from 'zod';
import { orgIdSchema } from '@/lib/validations/tenancy';

/** `GET /api/v1/admin/insights/workspaces/{id}`: a workspace's id, named `id`
 * as the other org routes name it, so a malformed one is not-found to a page
 * (`requireServerData`'s `notFound`). */
export const insightsWorkspaceParamsSchema = z.object({ id: orgIdSchema });
