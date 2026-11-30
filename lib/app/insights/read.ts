/**
 * The Insights read API's service (t-122, `.context/app/insights.md`): each
 * section's rows, read across every workspace, and handed to `figures.ts`.
 *
 * **Across workspaces, as system.** Facts and counts are tenant-owned, so
 * each read runs in `runAsSystem` with a reason, which logs it. Only a
 * platform admin reaches these (`withAdminAuth` on every route).
 *
 * **Narrow reads.** Each read selects the columns its figure needs and
 * nothing more: never a copy, a judge reply, a feedback message or a person.
 * Figures come from facts (t-120) and counts (t-121), which outlive the rows
 * a retention purge deletes, and from rows that are never purged: workspaces,
 * free code redemptions, feedback reports.
 *
 * **The install org is not a workspace.** It holds the install-wide quick
 * scan counts, so it is left out of the funnel and retention.
 */
import { NotFoundError, ValidationError } from '@/lib/api/errors';
import { prisma } from '@/lib/db/client';
import { runAsSystem } from '@/lib/tenancy/context';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';
import {
  FRICTION_METRICS,
  activityFigures,
  dayKey,
  feedbackFigures,
  frictionFigures,
  funnelFigures,
  liftFigures,
  retentionFigures,
  startOfDay,
  weekStart,
  workspaceFigures,
} from '@/lib/app/insights/figures';
import {
  DEFAULT_RANGE_DAYS,
  type InsightsActivity,
  type InsightsFeedback,
  type InsightsFriction,
  type InsightsFunnel,
  type InsightsLift,
  type InsightsQuery,
  type InsightsRange,
  type InsightsRetention,
  type InsightsWorkspace,
  MAX_RANGE_DAYS,
} from '@/lib/app/insights/wire';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** A resolved range, with its bounds as instants: `start` included, `end` not. */
export interface ResolvedRange {
  range: InsightsRange;
  start: Date;
  end: Date;
}

/** A 400 for the range, in the shape `validateQueryParams` refuses a query param with. */
function refuseRange(path: 'from' | 'to', message: string): never {
  throw new ValidationError('Invalid query parameters', { errors: [{ path, message }] });
}

/**
 * The range a query asks for: `to` defaults to today, `from` to the
 * {@link DEFAULT_RANGE_DAYS}th day back from `to`. Refused (400) when `from`
 * comes after `to` as resolved, or past {@link MAX_RANGE_DAYS} days.
 */
export function resolveRange(query: InsightsQuery, now = new Date()): ResolvedRange {
  const to = query.to ?? dayKey(now);
  const from =
    query.from ?? dayKey(new Date(startOfDay(to).getTime() - (DEFAULT_RANGE_DAYS - 1) * DAY_MS));
  const start = startOfDay(from);
  const end = new Date(startOfDay(to).getTime() + DAY_MS);
  // Checked as resolved: `from` alone may still come after today, `to`'s default.
  if (from > to) refuseRange(query.to ? 'to' : 'from', 'The last day comes on or after the first');
  if ((end.getTime() - start.getTime()) / DAY_MS > MAX_RANGE_DAYS) {
    refuseRange(query.from ? 'from' : 'to', `A range is at most ${MAX_RANGE_DAYS} days`);
  }
  return { range: { from, to }, start, end };
}

/** Facts made in the range. */
const madeIn = ({ start, end }: ResolvedRange) => ({ gte: start, lt: end });

/** Counter days in the range (a `@db.Date` compares at midnight UTC). */
const countedIn = madeIn;

/** Workspaces, leaving out the install org. */
const workspaces = { id: { not: INSTALL_ORG_ID } };

/** Activity by day: reviews by kind and way in, other facts, counted actions and code redemptions. */
export function readActivity(r: ResolvedRange): Promise<InsightsActivity> {
  return runAsSystem('app.insights: activity', async () => {
    const [reviews, facts, counts, redemptions] = await Promise.all([
      prisma.insightFact.findMany({
        where: { kind: 'REVIEW', occurredAt: madeIn(r) },
        select: { occurredAt: true, profile: true, setKind: true, via: true },
      }),
      prisma.insightFact.findMany({
        where: { kind: { in: ['REWRITE', 'COMPARISON', 'BATCH', 'SHARE'] }, occurredAt: madeIn(r) },
        select: { kind: true, occurredAt: true },
      }),
      prisma.insightCount.findMany({
        where: {
          day: countedIn(r),
          metric: {
            in: [
              'QUICK_SCAN_SIGNED_IN',
              'QUICK_SCAN_SIGNED_OUT',
              'COACHING_STARTED',
              'REPORT_OPENED',
              'REPORT_PDF_DOWNLOADED',
            ],
          },
        },
        select: { day: true, metric: true, count: true },
      }),
      prisma.reviewCodeRedemption.findMany({
        where: { createdAt: madeIn(r) },
        select: { createdAt: true },
      }),
    ]);
    return activityFigures(r.range, {
      reviews,
      facts: facts.flatMap((f) => (f.kind === 'REVIEW' ? [] : [{ ...f, kind: f.kind }])),
      counts,
      redemptions,
    });
  });
}

/** The funnel of the workspaces made in the range, as far as each has got by now. */
export function readFunnel(r: ResolvedRange): Promise<InsightsFunnel> {
  return runAsSystem('app.insights: funnel', async () => {
    const orgs = await prisma.org.findMany({
      where: { ...workspaces, createdAt: madeIn(r) },
      select: { id: true, createdAt: true },
    });
    const facts =
      orgs.length === 0
        ? []
        : await prisma.insightFact.findMany({
            where: {
              orgId: { in: orgs.map((o) => o.id) },
              kind: { in: ['REVIEW', 'REWRITE', 'COMPARISON', 'BATCH', 'SHARE'] },
            },
            select: {
              orgId: true,
              kind: true,
              occurredAt: true,
              status: true,
              setKind: true,
              overall: true,
            },
          });
    return funnelFigures(r.range, orgs, facts);
  });
}

/** The lift from comparisons made in the range that had an original. */
export function readLift(r: ResolvedRange): Promise<InsightsLift> {
  return runAsSystem('app.insights: lift', async () => {
    const facts = await prisma.insightFact.findMany({
      where: { kind: 'COMPARISON', occurredAt: madeIn(r), baseOverall: { not: null } },
      select: {
        frameworkVersionId: true,
        overall: true,
        appeals: true,
        baseOverall: true,
        baseAppeals: true,
      },
    });
    const ids = [
      ...new Set(facts.flatMap((f) => (f.frameworkVersionId ? [f.frameworkVersionId] : []))),
    ];
    const versions =
      ids.length === 0
        ? []
        : await prisma.frameworkVersion.findMany({
            where: { id: { in: ids } },
            select: { id: true, version: true, framework: { select: { name: true } } },
          });
    const labels = new Map(versions.map((v) => [v.id, `${v.framework.name} ${v.version}`]));
    return liftFigures(r.range, facts, labels);
  });
}

/** Friction over the range. */
export function readFriction(r: ResolvedRange): Promise<InsightsFriction> {
  return runAsSystem('app.insights: friction', async () => {
    const [reviews, rewrites, counts] = await Promise.all([
      prisma.insightFact.findMany({
        where: { kind: 'REVIEW', occurredAt: madeIn(r) },
        select: { status: true, judgeFailures: true, errorCode: true },
      }),
      prisma.insightFact.findMany({
        where: { kind: 'REWRITE', occurredAt: madeIn(r) },
        select: { status: true, errorCode: true, coached: true },
      }),
      prisma.insightCount.findMany({
        where: { day: countedIn(r), metric: { in: [...FRICTION_METRICS] } },
        select: { day: true, metric: true, count: true },
      }),
    ]);
    return frictionFigures(r.range, { reviews, rewrites, counts });
  });
}

/** Active workspaces and cohorts, over every week the range touches. */
export function readRetention(r: ResolvedRange): Promise<InsightsRetention> {
  const weeks = {
    gte: weekStart(r.start),
    lt: new Date(weekStart(startOfDay(r.range.to)).getTime() + WEEK_MS),
  };
  return runAsSystem('app.insights: retention', async () => {
    const [orgs, facts] = await Promise.all([
      prisma.org.findMany({
        where: { ...workspaces, createdAt: weeks },
        select: { id: true, createdAt: true },
      }),
      prisma.insightFact.findMany({
        where: { orgId: { not: INSTALL_ORG_ID }, occurredAt: weeks },
        select: { orgId: true, occurredAt: true },
      }),
    ]);
    return retentionFigures(r.range, orgs, facts);
  });
}

/** Feedback reports sent in the range, by kind, status and section. Read live; never the words. */
export function readFeedback(r: ResolvedRange): Promise<InsightsFeedback> {
  const where = { createdAt: madeIn(r) };
  return runAsSystem('app.insights: feedback', async () => {
    const [byKind, byStatus, bySection] = await Promise.all([
      prisma.feedbackReport.groupBy({ by: ['kind'], where, _count: { _all: true } }),
      prisma.feedbackReport.groupBy({ by: ['status'], where, _count: { _all: true } }),
      prisma.feedbackReport.groupBy({ by: ['section'], where, _count: { _all: true } }),
    ]);
    return feedbackFigures(r.range, {
      byKind: byKind.map((g) => ({ kind: g.kind, count: g._count._all })),
      byStatus: byStatus.map((g) => ({ status: g.status, count: g._count._all })),
      bySection: bySection.map((g) => ({ section: g.section, count: g._count._all })),
    });
  });
}

/** The earlier of two instants, either or both missing. */
const earliest = (a: Date | null, b: Date | null) => (a && b ? (a < b ? a : b) : (a ?? b));

/**
 * The later of two instants, either or both missing. A counter's `day` is its
 * UTC midnight, so a day counted after the latest fact reads as that day.
 */
const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));

/**
 * One workspace over the range (t-124): its facts and counts, read as system
 * with a reason naming it, which logs it. Exact counts; never a person or
 * content. Not found (404) for a workspace that does not exist, and for the
 * install org, which is not one.
 */
export function readWorkspace(orgId: string, r: ResolvedRange): Promise<InsightsWorkspace> {
  return runAsSystem(`app.insights: workspace ${orgId}`, async () => {
    const org =
      orgId === INSTALL_ORG_ID
        ? null
        : await prisma.org.findUnique({
            where: { id: orgId },
            select: { id: true, name: true, createdAt: true },
          });
    if (!org) throw new NotFoundError('Workspace not found');

    const [facts, counts, factBounds, countBounds] = await Promise.all([
      prisma.insightFact.findMany({
        where: { orgId, occurredAt: madeIn(r) },
        select: {
          kind: true,
          occurredAt: true,
          status: true,
          profile: true,
          setKind: true,
          via: true,
          judgeFailures: true,
          overall: true,
          baseOverall: true,
          projectId: true,
          coached: true,
        },
      }),
      prisma.insightCount.findMany({
        where: { orgId, day: countedIn(r) },
        select: { day: true, metric: true, count: true },
      }),
      prisma.insightFact.aggregate({
        where: { orgId },
        _min: { occurredAt: true },
        _max: { occurredAt: true },
      }),
      prisma.insightCount.aggregate({
        where: { orgId },
        _min: { day: true },
        _max: { day: true },
      }),
    ]);
    const ids = [
      ...new Set(
        facts.flatMap((f) =>
          f.kind === 'COMPARISON' && f.projectId && f.baseOverall !== null ? [f.projectId] : []
        )
      ),
    ];
    const projects =
      ids.length === 0
        ? []
        : await prisma.project.findMany({
            where: { id: { in: ids }, orgId },
            select: { id: true, name: true },
          });
    return workspaceFigures(r.range, {
      workspace: org,
      firstActivity: earliest(factBounds._min.occurredAt, countBounds._min.day),
      lastActivity: latest(factBounds._max.occurredAt, countBounds._max.day),
      facts,
      counts,
      projects: new Map(projects.map((p) => [p.id, p.name])),
    });
  });
}
