import type { Metadata } from 'next';
import { z } from 'zod';

import { ActivitySection } from '@/components/app/admin/insights/activity-section';
import { FeedbackSection } from '@/components/app/admin/insights/feedback-section';
import { FrictionSection } from '@/components/app/admin/insights/friction-section';
import { FunnelSection } from '@/components/app/admin/insights/funnel-section';
import { LiftSection } from '@/components/app/admin/insights/lift-section';
import {
  formatDay,
  rangeFrom,
  rangeQuery,
  type SearchParams,
} from '@/components/app/admin/insights/range';
import { RangeForm } from '@/components/app/admin/insights/range-form';
import { RetentionSection } from '@/components/app/admin/insights/retention-section';
import {
  WorkspacePicker,
  type PickableWorkspace,
} from '@/components/app/admin/insights/workspace-picker';
import { LoadFailedNotice } from '@/components/admin/load-failed-notice';
import { API } from '@/lib/api/endpoints';
import { loadServerData, requireServerData } from '@/lib/api/server-load';
import { logger } from '@/lib/logging';
import {
  insightsActivitySchema,
  insightsEndpoint,
  insightsFeedbackSchema,
  insightsFrictionSchema,
  insightsFunnelSchema,
  insightsLiftSchema,
  insightsRetentionSchema,
  type InsightsSection,
} from '@/lib/app/insights/wire';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';

/** The admin organisations list, as far as the workspace picker reads it. */
const orgsSchema = z.object({
  orgs: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string() })),
});

/**
 * The picker's workspaces, by name, the install org left out; `null` when the
 * list could not be read or is not what the route promises.
 */
async function readWorkspaces(): Promise<PickableWorkspace[] | null> {
  const result = await loadServerData<unknown>(API.ADMIN.ORGS);
  // A failed read is logged by `loadServerData`; a list it can't parse is logged here.
  if (!result.ok) return null;
  const parsed = orgsSchema.safeParse(result.data);
  if (!parsed.success) {
    logger.warn('Insights: the organisations list is not what the picker reads', {
      issues: parsed.error.issues.length,
    });
    return null;
  }
  return parsed.data.orgs
    .filter((o) => o.id !== INSTALL_ORG_ID)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const metadata: Metadata = {
  title: 'Insights',
  description:
    'How writers use HowDoesThisLand: activation, activity, score lift, friction, retention and feedback.',
};

/**
 * Admin — Insights (t-123, `.context/app/insights.md`).
 *
 * Thin server shell over the six `GET /api/v1/admin/insights/*` routes. One
 * date range, from the URL, drives every section: changing it is one
 * navigation, and the six sections are read here at once, in parallel, never
 * one by one from the browser. Platform admins only, as the routes are: the
 * page is in no org tier. A failed load throws to the admin error boundary
 * rather than drawing empty charts.
 *
 * Never a writer's copy or a judge's reply: the routes carry none.
 *
 * One workspace's figures (t-124) open from the picker, whose list is the
 * admin organisations list (`GET /api/v1/admin/orgs`), read with the rest.
 * It only fills the picker, so a failed read says so in the picker's place
 * rather than taking the figures down with it.
 */
export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { query, problem } = rangeFrom(await searchParams);
  const qs = rangeQuery(query);
  const read = async (section: InsightsSection) =>
    (await requireServerData<unknown>(`${insightsEndpoint(section)}${qs}`)).data;

  const [funnel, activity, lift, friction, retention, feedback, workspaces] = await Promise.all([
    read('funnel').then((d) => insightsFunnelSchema.parse(d)),
    read('activity').then((d) => insightsActivitySchema.parse(d)),
    read('lift').then((d) => insightsLiftSchema.parse(d)),
    read('friction').then((d) => insightsFrictionSchema.parse(d)),
    read('retention').then((d) => insightsRetentionSchema.parse(d)),
    read('feedback').then((d) => insightsFeedbackSchema.parse(d)),
    readWorkspaces(),
  ]);
  const range = activity.range;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Insights</h1>
        <p className="text-muted-foreground text-sm">
          How writers use HowDoesThisLand, {formatDay(range.from)} to {formatDay(range.to)}. Figures
          only: no one&rsquo;s copy or reviews are shown here.
        </p>
      </header>

      <RangeForm key={`${range.from}:${range.to}`} range={range} problem={problem} />
      {workspaces ? (
        <WorkspacePicker workspaces={workspaces} range={range} />
      ) : (
        <LoadFailedNotice what="the list of workspaces" />
      )}

      <FunnelSection funnel={funnel} />
      <ActivitySection activity={activity} />
      <LiftSection lift={lift} />
      <FrictionSection friction={friction} />
      <RetentionSection retention={retention} />
      <FeedbackSection feedback={feedback} />
    </div>
  );
}
