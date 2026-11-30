import type { Metadata } from 'next';
import Link from 'next/link';

import { BreadcrumbLabel } from '@/components/admin/breadcrumb-context';
import {
  formatDay,
  rangeFrom,
  rangeQuery,
  type SearchParams,
} from '@/components/app/admin/insights/range';
import { RangeForm } from '@/components/app/admin/insights/range-form';
import {
  WorkspaceActivitySection,
  WorkspaceFrictionSection,
  WorkspaceLiftSection,
  WorkspaceWeeksSection,
} from '@/components/app/admin/insights/workspace-sections';
import { requireServerData } from '@/lib/api/server-load';
import {
  ADMIN_INSIGHTS_PATH,
  adminInsightsWorkspacePath,
  insightsWorkspaceEndpoint,
  insightsWorkspaceSchema,
} from '@/lib/app/insights/wire';

export const metadata: Metadata = {
  title: 'Insights: one workspace',
  description: 'One workspace’s activity, scores and friction over a date range.',
};

/** A day and time as the page says it, in UTC. */
const formatInstant = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * Admin — Insights for one workspace (t-124, `.context/app/insights.md`).
 *
 * Thin server shell over `GET /api/v1/admin/insights/workspaces/{orgId}`,
 * with the range from the URL as the Insights page takes it. Platform admins
 * only, as the route is. A workspace that does not exist is a 404; any other
 * failed load throws to the admin error boundary.
 *
 * Exact counts, never a writer's copy, a judge's reply or a person: reading a
 * review still means asking the workspace for support access.
 */
export default async function InsightsWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { orgId } = await params;
  const { query, problem } = rangeFrom(await searchParams);
  const qs = rangeQuery(query);
  const { data } = await requireServerData<unknown>(`${insightsWorkspaceEndpoint(orgId)}${qs}`, {
    notFound: true,
  });
  const ws = insightsWorkspaceSchema.parse(data);
  const range = ws.range;

  return (
    <div className="space-y-6">
      <BreadcrumbLabel segment={orgId} label={ws.workspace.name} />
      <header className="space-y-1">
        <p className="text-sm">
          <Link href={`${ADMIN_INSIGHTS_PATH}${rangeQuery(range)}`} className="underline">
            ← Insights
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">{ws.workspace.name}</h1>
        <p className="text-muted-foreground text-sm">
          {formatDay(range.from)} to {formatDay(range.to)}. Made on{' '}
          {formatInstant(ws.workspace.createdAt)}
          {ws.firstActivity && ws.lastActivity
            ? `; active from ${formatInstant(ws.firstActivity)} to ${formatInstant(ws.lastActivity)}.`
            : '; nothing made yet.'}{' '}
          Exact figures, but no copy and no reviews: reading one needs the workspace to grant
          support access, which its{' '}
          <Link href={`/admin/orgs/${encodeURIComponent(ws.workspace.id)}`} className="underline">
            organisation page
          </Link>{' '}
          shows.
        </p>
      </header>

      <RangeForm
        key={`${range.from}:${range.to}`}
        range={range}
        problem={problem}
        path={adminInsightsWorkspacePath(ws.workspace.id)}
      />

      <WorkspaceActivitySection totals={ws.totals} />
      <WorkspaceWeeksSection weeks={ws.weeks} />
      <WorkspaceFrictionSection totals={ws.totals} />
      <WorkspaceLiftSection lift={ws.lift} />
    </div>
  );
}
