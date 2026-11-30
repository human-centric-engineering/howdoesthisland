/**
 * The Insights figures, computed from the rows `read.ts` loads (t-122,
 * `.context/app/insights.md`). Pure: no database, so each figure is tested
 * against a hand-written population.
 *
 * Every count leaves here as a {@link Cell}, hidden as `"<5"` when it is 1 to
 * 4 (owner ruling, 2026-11-29), and a mean or median over a hidden count is
 * `null`. A total is hidden on its own count, never added up from hidden
 * cells.
 */
import type { AssessmentSetKind, AssessmentVia, InsightMetric } from '@prisma/client';
import { z } from 'zod';
import { APPEALS } from '@/lib/app/frameworks/howdoesthisland/engine/model';
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, REPORT_SECTIONS } from '@/lib/app/feedback/wire';
import {
  type ActivityFigures,
  type Cell,
  FUNNEL_STEPS,
  type FunnelStep,
  HIDDEN_CELL,
  type InsightsActivity,
  type InsightsFeedback,
  type InsightsFriction,
  type InsightsFunnel,
  type InsightsLift,
  type InsightsRange,
  type InsightsRetention,
  type InsightsWorkspace,
  type ReviewKind,
  SMALL_CELL,
  type WorkspaceLift,
} from '@/lib/app/insights/wire';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const HOUR_MS = 60 * 60 * 1000;

/** A count as the API shows it: hidden as `"<5"` when it is 1 to 4. */
export function cell(n: number): Cell {
  return n > 0 && n < SMALL_CELL ? HIDDEN_CELL : n;
}

/** Whether a count is shown: a mean or median over a hidden one is not. */
const shown = (n: number) => cell(n) !== HIDDEN_CELL;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** The mean, to one decimal place, or `null` with nothing to go on or a hidden count. */
export function meanOf(values: number[]): number | null {
  if (values.length === 0 || !shown(values.length)) return null;
  return round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}

/** The median, to one decimal place, or `null` with nothing to go on or a hidden count. */
export function medianOf(values: number[]): number | null {
  if (values.length === 0 || !shown(values.length)) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return round1(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

/** The UTC day `at` falls on, `YYYY-MM-DD`. */
export const dayKey = (at: Date): string => at.toISOString().slice(0, 10);

/** The start of a `YYYY-MM-DD` UTC day. */
export const startOfDay = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** The Monday that starts the UTC week `at` falls in. */
export function weekStart(at: Date): Date {
  const day = startOfDay(dayKey(at));
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * DAY_MS);
}

/** Every day of the range, in order. */
export function daysOf(range: InsightsRange): string[] {
  const days: string[] = [];
  for (let t = startOfDay(range.from).getTime(); t <= startOfDay(range.to).getTime(); t += DAY_MS) {
    days.push(dayKey(new Date(t)));
  }
  return days;
}

/** Every week the range touches, by its Monday, in order. */
export function weeksOf(range: InsightsRange): Date[] {
  const weeks: Date[] = [];
  const last = weekStart(startOfDay(range.to)).getTime();
  for (let t = weekStart(startOfDay(range.from)).getTime(); t <= last; t += WEEK_MS) {
    weeks.push(new Date(t));
  }
  return weeks;
}

// ─── Activity ────────────────────────────────────────────────────────────────

/** A `REVIEW` fact as activity reads it. */
export interface ActivityReview {
  occurredAt: Date;
  profile: string | null;
  setKind: AssessmentSetKind | null;
  via: AssessmentVia | null;
}

/** Any other fact as activity reads it. */
export interface ActivityFact {
  kind: 'REWRITE' | 'COMPARISON' | 'BATCH' | 'SHARE';
  occurredAt: Date;
}

/** A counter row: one workspace's count of one metric on one day. */
export interface CountRow {
  day: Date;
  metric: InsightMetric;
  count: number;
}

/** What kind of review a `REVIEW` fact was (`.context/app/insights.md`, Kinds of review). */
export function reviewKind(review: Pick<ActivityReview, 'profile' | 'setKind'>): ReviewKind {
  if (review.setKind === 'COMPARISON') return 'comparison';
  if (review.setKind === 'BATCH') return 'batch';
  if (review.profile === 'quick') return 'quick';
  if (review.profile === 'full') return 'full';
  return 'focused';
}

interface ActivityTally {
  reviews: Record<ReviewKind, number>;
  waysIn: { app: number; api: number; mcp: number };
  codeRedemptions: number;
  rewrites: number;
  comparisons: number;
  batches: number;
  shares: number;
  coachingStarted: number;
  quickScans: { signedIn: number; signedOut: number };
  reportsOpened: number;
  pdfsDownloaded: number;
}

function emptyTally(): ActivityTally {
  return {
    reviews: { quick: 0, full: 0, focused: 0, comparison: 0, batch: 0 },
    waysIn: { app: 0, api: 0, mcp: 0 },
    codeRedemptions: 0,
    rewrites: 0,
    comparisons: 0,
    batches: 0,
    shares: 0,
    coachingStarted: 0,
    quickScans: { signedIn: 0, signedOut: 0 },
    reportsOpened: 0,
    pdfsDownloaded: 0,
  };
}

const FACT_FIELD = {
  REWRITE: 'rewrites',
  COMPARISON: 'comparisons',
  BATCH: 'batches',
  SHARE: 'shares',
} as const satisfies Record<ActivityFact['kind'], keyof ActivityTally>;

const VIA_FIELD = { APP: 'app', API: 'api', MCP: 'mcp' } as const satisfies Record<
  AssessmentVia,
  keyof ActivityTally['waysIn']
>;

/** Adds a counter's count to the tally; a metric activity doesn't show is left out. */
function addCount(tally: ActivityTally, row: CountRow): void {
  switch (row.metric) {
    case 'QUICK_SCAN_SIGNED_IN':
      tally.quickScans.signedIn += row.count;
      break;
    case 'QUICK_SCAN_SIGNED_OUT':
      tally.quickScans.signedOut += row.count;
      break;
    case 'COACHING_STARTED':
      tally.coachingStarted += row.count;
      break;
    case 'REPORT_OPENED':
      tally.reportsOpened += row.count;
      break;
    case 'REPORT_PDF_DOWNLOADED':
      tally.pdfsDownloaded += row.count;
      break;
    default:
      break;
  }
}

function tallyCells(t: ActivityTally): ActivityFigures {
  return {
    reviews: {
      quick: cell(t.reviews.quick),
      full: cell(t.reviews.full),
      focused: cell(t.reviews.focused),
      comparison: cell(t.reviews.comparison),
      batch: cell(t.reviews.batch),
    },
    waysIn: { app: cell(t.waysIn.app), api: cell(t.waysIn.api), mcp: cell(t.waysIn.mcp) },
    codeRedemptions: cell(t.codeRedemptions),
    rewrites: cell(t.rewrites),
    comparisons: cell(t.comparisons),
    batches: cell(t.batches),
    shares: cell(t.shares),
    coachingStarted: cell(t.coachingStarted),
    quickScans: { signedIn: cell(t.quickScans.signedIn), signedOut: cell(t.quickScans.signedOut) },
    reportsOpened: cell(t.reportsOpened),
    pdfsDownloaded: cell(t.pdfsDownloaded),
  };
}

/** Activity, each day of the range and in total. Rows outside the range are ignored. */
export function activityFigures(
  range: InsightsRange,
  rows: {
    reviews: ActivityReview[];
    facts: ActivityFact[];
    counts: CountRow[];
    redemptions: { createdAt: Date }[];
  }
): InsightsActivity {
  const days = daysOf(range);
  const byDay = new Map(days.map((d) => [d, emptyTally()]));
  const total = emptyTally();
  const both = (at: Date, add: (t: ActivityTally) => void) => {
    const tally = byDay.get(dayKey(at));
    if (!tally) return;
    add(tally);
    add(total);
  };

  for (const review of rows.reviews) {
    both(review.occurredAt, (t) => {
      t.reviews[reviewKind(review)] += 1;
      if (review.via) t.waysIn[VIA_FIELD[review.via]] += 1;
    });
  }
  for (const fact of rows.facts) {
    both(fact.occurredAt, (t) => {
      t[FACT_FIELD[fact.kind]] += 1;
    });
  }
  for (const row of rows.counts) both(row.day, (t) => addCount(t, row));
  for (const { createdAt } of rows.redemptions) {
    both(createdAt, (t) => {
      t.codeRedemptions += 1;
    });
  }

  return {
    range,
    days: days.map((day) => ({ day, ...tallyCells(byDay.get(day) ?? emptyTally()) })),
    totals: tallyCells(total),
  };
}

// ─── Funnel ──────────────────────────────────────────────────────────────────

/** A fact as the funnel reads it. */
export interface FunnelFact {
  orgId: string | null;
  kind: 'REVIEW' | 'REWRITE' | 'COMPARISON' | 'BATCH' | 'SHARE';
  occurredAt: Date;
  status: string | null;
  /** A `REVIEW`'s set kind: a member of a comparison or batch is counted with its set, not on its own. */
  setKind: AssessmentSetKind | null;
  /** A `COMPARISON`'s best draft score: none when no draft got one (every draft failed, or it was deleted running). */
  overall: number | null;
}

/** The statuses a review ends with a report in. */
const WITH_REPORT = new Set(['COMPLETED', 'PARTIAL']);

/**
 * How long before its batch an item's review is made: they are written in one
 * transaction, the reviews first (`lib/app/batches/service.ts`). The minute
 * t-120's backfill tells a comparison's own drafts from a review that joined
 * it by.
 */
export const BATCH_ITEM_WINDOW_MS = 60 * 1000;

/** Whether a review ended with a report. */
const reported = (fact: FunnelFact) => fact.status !== null && WITH_REPORT.has(fact.status);

/**
 * Which steps a fact moves a workspace towards (none for a review with no
 * report, a failed rewrite, a comparison with no scored draft, or a batch none
 * of whose items got a report).
 *
 * **A comparison or batch is one review**, however many drafts or items it
 * has (owner, 2026-11-30): "second review" is about coming back, not about
 * three drafts sent at once. So a member review is counted with its set, not
 * on its own: a comparison once a draft was scored (also when it counts as a
 * comparison), and a batch once an item's review ended with a report.
 * `batchReported` says the last, since a batch's fact holds no outcome.
 */
function funnelStepsOf(
  fact: FunnelFact,
  batchReported: (batch: FunnelFact) => boolean
): ('review' | 'rewrite_or_comparison' | 'shared')[] {
  switch (fact.kind) {
    case 'REVIEW':
      return fact.setKind === null && reported(fact) ? ['review'] : [];
    case 'BATCH':
      return batchReported(fact) ? ['review'] : [];
    case 'REWRITE':
      return fact.status === 'COMPLETED' ? ['rewrite_or_comparison'] : [];
    case 'COMPARISON':
      // Completed as the rewrite is: a comparison counts once a draft was scored.
      return fact.overall !== null ? ['review', 'rewrite_or_comparison'] : [];
    case 'SHARE':
      return ['shared'];
  }
}

/**
 * The funnel of the workspaces made in the range: how many have reached each
 * step by now, and the median hours from being made to it. Facts of other
 * workspaces are ignored.
 */
export function funnelFigures(
  range: InsightsRange,
  orgs: { id: string; createdAt: Date }[],
  facts: FunnelFact[]
): InsightsFunnel {
  const reviews = new Map<string, number[]>();
  const firsts = new Map<string, Partial<Record<FunnelStep, number>>>();
  for (const org of orgs) {
    reviews.set(org.id, []);
    firsts.set(org.id, {});
  }

  // Each workspace's batch items that got a report, by when they were made.
  const reportedItems = new Map<string, number[]>();
  for (const fact of facts) {
    if (fact.orgId && fact.kind === 'REVIEW' && fact.setKind === 'BATCH' && reported(fact)) {
      const list = reportedItems.get(fact.orgId) ?? [];
      list.push(fact.occurredAt.getTime());
      reportedItems.set(fact.orgId, list);
    }
  }
  const batchReported = (batch: FunnelFact) => {
    const at = batch.occurredAt.getTime();
    return (reportedItems.get(batch.orgId ?? '') ?? []).some(
      (item) => item <= at && at - item <= BATCH_ITEM_WINDOW_MS
    );
  };

  for (const fact of facts) {
    if (!fact.orgId) continue;
    const mine = firsts.get(fact.orgId);
    if (!mine) continue;
    const at = fact.occurredAt.getTime();
    for (const step of funnelStepsOf(fact, batchReported)) {
      if (step === 'review') {
        reviews.get(fact.orgId)?.push(at);
      } else if (mine[step] === undefined || at < (mine[step] ?? at)) {
        mine[step] = at;
      }
    }
  }
  for (const [orgId, times] of reviews) {
    const mine = firsts.get(orgId);
    if (!mine) continue;
    times.sort((a, b) => a - b);
    if (times.length > 0) mine.first_review = times[0];
    if (times.length > 1) mine.second_review = times[1];
  }

  return {
    range,
    steps: FUNNEL_STEPS.map((step) => {
      if (step === 'signed_up') {
        return { step, workspaces: cell(orgs.length), medianHoursFromSignUp: null };
      }
      const hours: number[] = [];
      for (const org of orgs) {
        const at = firsts.get(org.id)?.[step];
        if (at !== undefined) hours.push(Math.max(0, at - org.createdAt.getTime()) / HOUR_MS);
      }
      return { step, workspaces: cell(hours.length), medianHoursFromSignUp: medianOf(hours) };
    }),
  };
}

// ─── Score lift ──────────────────────────────────────────────────────────────

/** A `COMPARISON` fact as the lift reads it. */
export interface LiftFact {
  frameworkVersionId: string | null;
  overall: number | null;
  appeals: unknown;
  baseOverall: number | null;
  baseAppeals: unknown;
}

/** A fact's appeal scores, as written by `appealsOf` (`facts.ts`): checked, never cast. */
const appealsSchema = z.record(z.string(), z.number());

function appealsOf(value: unknown): Record<string, number> {
  const parsed = appealsSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function liftOf(pairs: { base: number; draft: number }[]) {
  return {
    comparisons: cell(pairs.length),
    base: meanOf(pairs.map((p) => p.base)),
    draft: meanOf(pairs.map((p) => p.draft)),
    lift: meanOf(pairs.map((p) => p.draft - p.base)),
    improved: shown(pairs.length)
      ? cell(pairs.filter((p) => p.draft > p.base).length)
      : HIDDEN_CELL,
  };
}

/**
 * The lift from comparisons with an original and a scored draft: overall, by
 * appeal and by framework version. A version is named by `labels`, or by its
 * id when its label is not found.
 */
export function liftFigures(
  range: InsightsRange,
  facts: LiftFact[],
  labels: Map<string, string>
): InsightsLift {
  const scored = facts.filter(
    (f): f is LiftFact & { overall: number; baseOverall: number } =>
      f.overall !== null && f.baseOverall !== null
  );
  const pairs = (list: typeof scored) =>
    list.map((f) => ({ base: f.baseOverall, draft: f.overall }));

  const byVersion = new Map<string, typeof scored>();
  for (const fact of scored) {
    if (!fact.frameworkVersionId) continue;
    const list = byVersion.get(fact.frameworkVersionId) ?? [];
    list.push(fact);
    byVersion.set(fact.frameworkVersionId, list);
  }

  return {
    range,
    overall: liftOf(pairs(scored)),
    byAppeal: APPEALS.map((appeal) => {
      const appealPairs: { base: number; draft: number }[] = [];
      for (const fact of scored) {
        const base = appealsOf(fact.baseAppeals)[appeal];
        const draft = appealsOf(fact.appeals)[appeal];
        if (base !== undefined && draft !== undefined) appealPairs.push({ base, draft });
      }
      return { appeal, ...liftOf(appealPairs) };
    }),
    byVersion: [...byVersion.entries()]
      .map(([id, list]) => ({
        frameworkVersion: { id, label: labels.get(id) ?? id },
        ...liftOf(pairs(list)),
      }))
      .sort((a, b) =>
        a.frameworkVersion.label.localeCompare(b.frameworkVersion.label, undefined, {
          numeric: true,
        })
      ),
  };
}

// ─── Friction ────────────────────────────────────────────────────────────────

/** A `REVIEW` fact as friction reads it. */
export interface FrictionReview {
  status: string | null;
  judgeFailures: number | null;
  errorCode: string | null;
}

/** A `REWRITE` fact as friction reads it. */
export interface FrictionRewrite {
  status: string | null;
  errorCode: string | null;
  coached: boolean | null;
}

/** Failures by their code, most first, then by code. */
function byCode(rows: { status: string | null; errorCode: string | null }[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.status !== 'FAILED' || !row.errorCode) continue;
    counts.set(row.errorCode, (counts.get(row.errorCode) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([code, count]) => ({ code, count: cell(count) }));
}

/** The counted actions friction reads: what `read.ts` asks the counters for. */
export const FRICTION_METRICS = [
  'REVIEW_REFUSED_CREDITS',
  'REVIEW_REFUSED_BUDGET',
  'REWRITE_REFUSED_CREDITS',
  'REWRITE_REFUSED_BUDGET',
  'INTAKE_REFUSED',
  'REVIEW_DELETED_RUNNING',
  'REVIEW_DELETED_SOON',
  'REVIEW_DELETED_LATER',
  'REVIEW_KEPT_NOWHERE',
  'COACHING_STARTED',
] as const satisfies readonly InsightMetric[];

/** Friction over the range: reviews' and rewrites' ends, and the counted refusals, deletes and coaching. */
export function frictionFigures(
  range: InsightsRange,
  rows: { reviews: FrictionReview[]; rewrites: FrictionRewrite[]; counts: CountRow[] }
): InsightsFriction {
  const status = (s: string) => rows.reviews.filter((r) => r.status === s).length;
  const metric = (m: (typeof FRICTION_METRICS)[number]) =>
    cell(rows.counts.filter((c) => c.metric === m).reduce((sum, c) => sum + c.count, 0));

  return {
    range,
    reviews: {
      total: cell(rows.reviews.length),
      completed: cell(status('COMPLETED')),
      partial: cell(status('PARTIAL')),
      failed: cell(status('FAILED')),
      cancelled: cell(status('CANCELLED')),
      withJudgeFailures: cell(rows.reviews.filter((r) => (r.judgeFailures ?? 0) > 0).length),
      judgeFailures: cell(rows.reviews.reduce((sum, r) => sum + (r.judgeFailures ?? 0), 0)),
    },
    reviewErrors: byCode(rows.reviews),
    rewrites: {
      total: cell(rows.rewrites.length),
      failed: cell(rows.rewrites.filter((r) => r.status === 'FAILED').length),
    },
    rewriteErrors: byCode(rows.rewrites),
    refusals: {
      reviewCredits: metric('REVIEW_REFUSED_CREDITS'),
      reviewBudget: metric('REVIEW_REFUSED_BUDGET'),
      rewriteCredits: metric('REWRITE_REFUSED_CREDITS'),
      rewriteBudget: metric('REWRITE_REFUSED_BUDGET'),
    },
    intakeRefused: metric('INTAKE_REFUSED'),
    deleted: {
      running: metric('REVIEW_DELETED_RUNNING'),
      soon: metric('REVIEW_DELETED_SOON'),
      later: metric('REVIEW_DELETED_LATER'),
    },
    keptNowhere: metric('REVIEW_KEPT_NOWHERE'),
    coaching: {
      started: metric('COACHING_STARTED'),
      coachedRewrites: cell(rows.rewrites.filter((r) => r.coached === true).length),
    },
  };
}

// ─── Retention ───────────────────────────────────────────────────────────────

/**
 * Active workspaces by week (any fact that week), and cohorts by the week a
 * workspace was made, over every week the range touches. Facts and
 * workspaces outside those weeks are ignored.
 */
export function retentionFigures(
  range: InsightsRange,
  orgs: { id: string; createdAt: Date }[],
  facts: { orgId: string | null; occurredAt: Date }[]
): InsightsRetention {
  const weeks = weeksOf(range);
  const index = new Map(weeks.map((w, i) => [w.getTime(), i]));
  const activeIn = weeks.map(() => new Set<string>());
  for (const fact of facts) {
    if (!fact.orgId) continue;
    const i = index.get(weekStart(fact.occurredAt).getTime());
    if (i !== undefined) activeIn[i].add(fact.orgId);
  }

  const cohorts = weeks.map(() => [] as string[]);
  for (const org of orgs) {
    const i = index.get(weekStart(org.createdAt).getTime());
    if (i !== undefined) cohorts[i].push(org.id);
  }

  return {
    range,
    weeks: weeks.map((w, i) => ({ week: dayKey(w), activeWorkspaces: cell(activeIn[i].size) })),
    cohorts: weeks.map((w, i) => ({
      week: dayKey(w),
      size: cell(cohorts[i].length),
      active: activeIn
        .slice(i)
        .map((active) => cell(cohorts[i].filter((id) => active.has(id)).length)),
    })),
  };
}

// ─── Feedback ────────────────────────────────────────────────────────────────

/**
 * Section counts by key: none as `none`, and a section the report no longer
 * has (or never had) as `other`, so the sections always add up to the total.
 */
function sectionCounts(rows: { section: string | null; count: number }[]): Map<string, number> {
  const known = new Set<string>(REPORT_SECTIONS);
  const counts = new Map<string, number>();
  for (const { section, count } of rows) {
    const key = section === null ? 'none' : known.has(section) ? section : 'other';
    counts.set(key, (counts.get(key) ?? 0) + count);
  }
  return counts;
}

/** Feedback reports by kind, status and section, every key listed in order, from grouped counts. */
export function feedbackFigures(
  range: InsightsRange,
  grouped: {
    byKind: { kind: string; count: number }[];
    byStatus: { status: string; count: number }[];
    bySection: { section: string | null; count: number }[];
  }
): InsightsFeedback {
  const list = (keys: readonly string[], counts: Map<string, number>) =>
    keys.map((key) => ({ key, count: cell(counts.get(key) ?? 0) }));
  const lower = (rows: { key: string; count: number }[]) =>
    new Map(rows.map((r) => [r.key.toLowerCase(), r.count]));

  const total = grouped.byKind.reduce((sum, r) => sum + r.count, 0);
  return {
    range,
    total: cell(total),
    byKind: list(
      FEEDBACK_KINDS,
      lower(grouped.byKind.map((r) => ({ key: r.kind, count: r.count })))
    ),
    byStatus: list(
      FEEDBACK_STATUSES,
      lower(grouped.byStatus.map((r) => ({ key: r.status, count: r.count })))
    ),
    bySection: list([...REPORT_SECTIONS, 'none', 'other'], sectionCounts(grouped.bySection)),
  };
}

// ─── One workspace (t-124) ───────────────────────────────────────────────────

/** A fact as the drill-down reads it: one workspace's, made in the range. */
export interface WorkspaceFact {
  kind: 'REVIEW' | 'REWRITE' | 'COMPARISON' | 'BATCH' | 'SHARE';
  occurredAt: Date;
  status: string | null;
  profile: string | null;
  setKind: AssessmentSetKind | null;
  via: AssessmentVia | null;
  judgeFailures: number | null;
  overall: number | null;
  baseOverall: number | null;
  projectId: string | null;
  coached: boolean | null;
}

/** The mean to one decimal place, exact (within one workspace nothing is hidden), or `null` with nothing to go on. */
function exactMean(values: number[]): number | null {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function exactLift(pairs: { base: number; draft: number }[]): WorkspaceLift {
  return {
    comparisons: pairs.length,
    base: exactMean(pairs.map((p) => p.base)),
    draft: exactMean(pairs.map((p) => p.draft)),
    lift: exactMean(pairs.map((p) => p.draft - p.base)),
    improved: pairs.filter((p) => p.draft > p.base).length,
  };
}

/** The sum of one metric's counts. */
const metricSum = (counts: CountRow[], metric: InsightMetric) =>
  counts.filter((c) => c.metric === metric).reduce((sum, c) => sum + c.count, 0);

/**
 * One workspace over the range, from its facts and counts (which outlive the
 * rows its purge deletes): totals, each week's activity and mean score, and
 * the lift by project. Exact counts: hiding is for figures across
 * workspaces (owner ruling, 2026-11-29). Facts and counts outside the range
 * are ignored. A project is named by `projects`, or `null` once deleted.
 */
export function workspaceFigures(
  range: InsightsRange,
  rows: {
    workspace: { id: string; name: string; createdAt: Date };
    firstActivity: Date | null;
    lastActivity: Date | null;
    facts: WorkspaceFact[];
    counts: CountRow[];
    projects: Map<string, string>;
  }
): InsightsWorkspace {
  const start = startOfDay(range.from).getTime();
  const end = startOfDay(range.to).getTime() + DAY_MS;
  const inRange = (at: Date) => at.getTime() >= start && at.getTime() < end;
  const facts = rows.facts.filter((f) => inRange(f.occurredAt));
  const counts = rows.counts.filter((c) => inRange(c.day));
  const of = (kind: WorkspaceFact['kind']) => facts.filter((f) => f.kind === kind);
  const reviews = of('REVIEW');
  const rewrites = of('REWRITE');
  const ended = (s: string) => reviews.filter((r) => r.status === s).length;
  const metric = (m: InsightMetric) => metricSum(counts, m);

  const byKind: Record<ReviewKind, number> = {
    quick: 0,
    full: 0,
    focused: 0,
    comparison: 0,
    batch: 0,
  };
  const waysIn = { app: 0, api: 0, mcp: 0 };
  for (const review of reviews) {
    byKind[reviewKind(review)] += 1;
    if (review.via) waysIn[VIA_FIELD[review.via]] += 1;
  }

  const weeks = weeksOf(range);
  const index = new Map(weeks.map((w, i) => [w.getTime(), i]));
  const perWeek = weeks.map(() => ({
    reviews: 0,
    rewrites: 0,
    comparisons: 0,
    shares: 0,
    scores: [] as number[],
  }));
  for (const fact of facts) {
    const i = index.get(weekStart(fact.occurredAt).getTime());
    if (i === undefined) continue;
    const week = perWeek[i];
    if (fact.kind === 'REVIEW') {
      week.reviews += 1;
      if (fact.overall !== null && fact.status !== null && WITH_REPORT.has(fact.status)) {
        week.scores.push(fact.overall);
      }
    } else if (fact.kind === 'REWRITE') week.rewrites += 1;
    else if (fact.kind === 'COMPARISON') week.comparisons += 1;
    else if (fact.kind === 'SHARE') week.shares += 1;
  }

  const lifted = of('COMPARISON').filter(
    (f): f is WorkspaceFact & { overall: number; baseOverall: number } =>
      f.overall !== null && f.baseOverall !== null
  );
  const byProject = new Map<string | null, { base: number; draft: number }[]>();
  for (const fact of lifted) {
    const list = byProject.get(fact.projectId) ?? [];
    list.push({ base: fact.baseOverall, draft: fact.overall });
    byProject.set(fact.projectId, list);
  }

  return {
    range,
    workspace: {
      id: rows.workspace.id,
      name: rows.workspace.name,
      createdAt: rows.workspace.createdAt.toISOString(),
    },
    firstActivity: rows.firstActivity?.toISOString() ?? null,
    lastActivity: rows.lastActivity?.toISOString() ?? null,
    totals: {
      reviews: byKind,
      waysIn,
      ended: {
        completed: ended('COMPLETED'),
        partial: ended('PARTIAL'),
        failed: ended('FAILED'),
        cancelled: ended('CANCELLED'),
      },
      judgeFailures: reviews.reduce((sum, r) => sum + (r.judgeFailures ?? 0), 0),
      rewrites: {
        total: rewrites.length,
        failed: rewrites.filter((r) => r.status === 'FAILED').length,
        coached: rewrites.filter((r) => r.coached === true).length,
      },
      comparisons: of('COMPARISON').length,
      batches: of('BATCH').length,
      shares: of('SHARE').length,
      counted: {
        reportsOpened: metric('REPORT_OPENED'),
        pdfsDownloaded: metric('REPORT_PDF_DOWNLOADED'),
        coachingStarted: metric('COACHING_STARTED'),
        intakeRefused: metric('INTAKE_REFUSED'),
        refusals: {
          reviewCredits: metric('REVIEW_REFUSED_CREDITS'),
          reviewBudget: metric('REVIEW_REFUSED_BUDGET'),
          rewriteCredits: metric('REWRITE_REFUSED_CREDITS'),
          rewriteBudget: metric('REWRITE_REFUSED_BUDGET'),
        },
        deleted: {
          running: metric('REVIEW_DELETED_RUNNING'),
          soon: metric('REVIEW_DELETED_SOON'),
          later: metric('REVIEW_DELETED_LATER'),
        },
        keptNowhere: metric('REVIEW_KEPT_NOWHERE'),
      },
    },
    weeks: weeks.map((w, i) => {
      const { scores, ...week } = perWeek[i];
      return { week: dayKey(w), ...week, scored: scores.length, meanScore: exactMean(scores) };
    }),
    lift: {
      overall: exactLift(lifted.map((f) => ({ base: f.baseOverall, draft: f.overall }))),
      // Named projects in name order, then deleted ones by id, then none.
      byProject: [...byProject.entries()]
        .map(([id, pairs]) => ({
          project: id === null ? null : { id, name: rows.projects.get(id) ?? null },
          ...exactLift(pairs),
        }))
        .sort((a, b) => {
          const rank = (p: typeof a.project) => (p === null ? 2 : p.name === null ? 1 : 0);
          return (
            rank(a.project) - rank(b.project) ||
            (a.project?.name ?? a.project?.id ?? '').localeCompare(
              b.project?.name ?? b.project?.id ?? '',
              undefined,
              { numeric: true }
            )
          );
        }),
    },
  };
}
