/**
 * The Insights drill-down route's path (t-124): the `[orgId]` segment, as the
 * route parses it and the registry declares it. Its own module so the
 * registry need not import the route's service.
 */
import { z } from 'zod';
import { orgIdSchema } from '@/lib/validations/tenancy';

/** `GET /api/v1/admin/insights/workspaces/{orgId}`: a workspace's id. */
export const insightsWorkspaceParamsSchema = z.object({ orgId: orgIdSchema });
