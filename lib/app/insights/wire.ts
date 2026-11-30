/**
 * The Insights read API on the wire (t-122, `.context/app/insights.md`): the
 * date range every figure is asked for, and what each section answers.
 * Client-safe: the Insights page (t-123) parses with these too.
 *
 * **Small cells are hidden.** Every count the API answers across workspaces
 * is a {@link cellSchema}: the number, or `"<5"` when it is 1 to 4, so no
 * figure picks out a writer (owner ruling, 2026-11-29). Nought is shown: it
 * picks out nobody. A mean or median over a hidden count is `null`.
 *
 * **Nothing about a person or their copy.** No response carries a user id,
 * a writer's copy, a judge's reply or a feedback message: only counts, kinds,
 * days, scores and model versions.
 */
import { z } from 'zod';

/** The Insights page (t-123). */
export const ADMIN_INSIGHTS_PATH = '/admin/insights';

/** The page's sections, each read from its own route. */
export const INSIGHTS_SECTIONS = [
  'funnel',
  'activity',
  'lift',
  'friction',
  'retention',
  'feedback',
] as const;

export type InsightsSection = (typeof INSIGHTS_SECTIONS)[number];

/** A section's route: `GET /api/v1/admin/insights/{section}`. */
export const insightsEndpoint = (section: InsightsSection): string =>
  `/api/v1/admin/insights/${section}`;

/** A count shown only from this many: below it (and above nought) it reads `"<5"`. */
export const SMALL_CELL = 5;

/** What a hidden count reads. */
export const HIDDEN_CELL = '<5';

/** The longest range one request may ask for, in days, both ends included. */
export const MAX_RANGE_DAYS = 366;

/** The range asked for when none is given: the last this many days, today included. */
export const DEFAULT_RANGE_DAYS = 30;

/** A count across workspaces: the number, or `"<5"` for 1 to 4. */
export const cellSchema = z.union([z.number().int().nonnegative(), z.literal(HIDDEN_CELL)]);

export type Cell = z.infer<typeof cellSchema>;

/** A day, `YYYY-MM-DD`, read as a UTC day: a real one, so `2026-13-01` is refused. */
const day = z.iso.date('A day is a real YYYY-MM-DD date');

/**
 * Every Insights route's query: `from` and `to` are UTC days, both included.
 * Either may be left out: `to` is then today, and `from` the
 * {@link DEFAULT_RANGE_DAYS}th day back from `to`.
 */
export const insightsQuerySchema = z
  .object({ from: day.optional(), to: day.optional() })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    message: 'The last day comes on or after the first',
  });

export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

/** The range a figure covers, as resolved: UTC days, both included. */
export const insightsRangeSchema = z.strictObject({ from: day, to: day });

export type InsightsRange = z.infer<typeof insightsRangeSchema>;

/** A mean or median, to one decimal place: `null` when it has nothing to go on, or its count is hidden. */
const figure = z.number().nullable();

// ─── Activity ────────────────────────────────────────────────────────────────

/**
 * Reviews by kind: run for a `comparison` or a `batch`, else by the profile
 * asked for (`quick`, `full`, or `focused`: a catalogue group or the writer's
 * own judges).
 */
export const REVIEW_KINDS = ['quick', 'full', 'focused', 'comparison', 'batch'] as const;

export type ReviewKind = (typeof REVIEW_KINDS)[number];

/** The ways in a review is asked for: the web app, an API key, or MCP. */
export const WAYS_IN = ['app', 'api', 'mcp'] as const;

const activityFigures = z.strictObject({
  reviews: z.strictObject({
    quick: cellSchema,
    full: cellSchema,
    focused: cellSchema,
    comparison: cellSchema,
    batch: cellSchema,
  } satisfies Record<ReviewKind, typeof cellSchema>),
  /** Reviews by the way they were asked for. */
  waysIn: z.strictObject({ app: cellSchema, api: cellSchema, mcp: cellSchema }),
  /** Free review codes redeemed: beside the ways in, never one of them (credits are pooled). */
  codeRedemptions: cellSchema,
  rewrites: cellSchema,
  comparisons: cellSchema,
  batches: cellSchema,
  shares: cellSchema,
  coachingStarted: cellSchema,
  /** Quick scans, install-wide: with an account (`signedIn`) or without. */
  quickScans: z.strictObject({ signedIn: cellSchema, signedOut: cellSchema }),
  reportsOpened: cellSchema,
  pdfsDownloaded: cellSchema,
});

export type ActivityFigures = z.infer<typeof activityFigures>;

/** `GET /api/v1/admin/insights/activity`: each day of the range, and the range's totals. */
export const insightsActivitySchema = z.strictObject({
  range: insightsRangeSchema,
  days: z.array(activityFigures.extend({ day })),
  totals: activityFigures,
});

export type InsightsActivity = z.infer<typeof insightsActivitySchema>;

// ─── Funnel ──────────────────────────────────────────────────────────────────

/**
 * The activation funnel's steps, each reached by a workspace's earliest fact
 * of its kind: made (`signed_up`), its first and second review (one on its own
 * with a report, or one comparison or batch, however many drafts or items),
 * its first completed rewrite or comparison with a scored draft, its first
 * share.
 */
export const FUNNEL_STEPS = [
  'signed_up',
  'first_review',
  'second_review',
  'rewrite_or_comparison',
  'shared',
] as const;

export type FunnelStep = (typeof FUNNEL_STEPS)[number];

/** `GET /api/v1/admin/insights/funnel`: the workspaces made in the range, and how far each has got by now. */
export const insightsFunnelSchema = z.strictObject({
  range: insightsRangeSchema,
  steps: z.array(
    z.strictObject({
      step: z.enum(FUNNEL_STEPS),
      /** Workspaces made in the range that have reached this step. */
      workspaces: cellSchema,
      /** Of those, the median hours from the workspace being made to this step. */
      medianHoursFromSignUp: figure,
    })
  ),
});

export type InsightsFunnel = z.infer<typeof insightsFunnelSchema>;

// ─── Score lift ──────────────────────────────────────────────────────────────

const liftFigures = z.strictObject({
  /** Comparisons with an original that go into the means. */
  comparisons: cellSchema,
  /** The original's mean score. */
  base: figure,
  /** The best new draft's mean score. */
  draft: figure,
  /** The mean of draft less original. */
  lift: figure,
  /** Comparisons whose best draft scored above the original. */
  improved: cellSchema,
});

/** `GET /api/v1/admin/insights/lift`: the "17 → 69", from comparisons made in the range that had an original. */
export const insightsLiftSchema = z.strictObject({
  range: insightsRangeSchema,
  overall: liftFigures,
  byAppeal: z.array(liftFigures.extend({ appeal: z.string() })),
  byVersion: z.array(
    liftFigures.extend({
      frameworkVersion: z.strictObject({ id: z.string(), label: z.string() }),
    })
  ),
});

export type InsightsLift = z.infer<typeof insightsLiftSchema>;

// ─── Friction ────────────────────────────────────────────────────────────────

const codeCount = z.strictObject({ code: z.string(), count: cellSchema });

/** `GET /api/v1/admin/insights/friction`: where reviews and rewrites fail, are refused, or are thrown away. */
export const insightsFrictionSchema = z.strictObject({
  range: insightsRangeSchema,
  reviews: z.strictObject({
    total: cellSchema,
    completed: cellSchema,
    partial: cellSchema,
    failed: cellSchema,
    cancelled: cellSchema,
    /** Reviews with at least one failed judge. */
    withJudgeFailures: cellSchema,
    /** Failed judges, across every review. */
    judgeFailures: cellSchema,
  }),
  /** Failed reviews by their code, most first. */
  reviewErrors: z.array(codeCount),
  rewrites: z.strictObject({ total: cellSchema, failed: cellSchema }),
  /** Failed rewrites by their code, most first. */
  rewriteErrors: z.array(codeCount),
  /** Requests refused for credits or the AI budget as they were made (402). */
  refusals: z.strictObject({
    reviewCredits: cellSchema,
    reviewBudget: cellSchema,
    rewriteCredits: cellSchema,
    rewriteBudget: cellSchema,
  }),
  /** Files and pages intake refused. */
  intakeRefused: cellSchema,
  /** Reviews a writer deleted: still running, within ten minutes of the report, or later. */
  deleted: z.strictObject({ running: cellSchema, soon: cellSchema, later: cellSchema }),
  /** `store: false` reviews: run, answered and kept nowhere. */
  keptNowhere: cellSchema,
  /** Coaching conversations started, against rewrites made after coaching. */
  coaching: z.strictObject({ started: cellSchema, coachedRewrites: cellSchema }),
});

export type InsightsFriction = z.infer<typeof insightsFrictionSchema>;

// ─── Retention ───────────────────────────────────────────────────────────────

/**
 * `GET /api/v1/admin/insights/retention`, by UTC week (Monday to Sunday,
 * named by its Monday), over every week the range touches: the workspaces
 * active each week, and cohorts by the week a workspace was made.
 */
export const insightsRetentionSchema = z.strictObject({
  range: insightsRangeSchema,
  weeks: z.array(z.strictObject({ week: day, activeWorkspaces: cellSchema })),
  cohorts: z.array(
    z.strictObject({
      week: day,
      /** Workspaces made that week. */
      size: cellSchema,
      /** Of those, how many were active in their first week, their second, and so on, up to the range's last week. */
      active: z.array(cellSchema),
    })
  ),
});

export type InsightsRetention = z.infer<typeof insightsRetentionSchema>;

// ─── Feedback ────────────────────────────────────────────────────────────────

const keyCount = z.strictObject({ key: z.string(), count: cellSchema });

/**
 * `GET /api/v1/admin/insights/feedback`: feedback reports sent in the range,
 * by kind, by the team's status and by the report section they are about
 * (`none` when about no section, `other` for one the report no longer has).
 * Read live, never the words.
 */
export const insightsFeedbackSchema = z.strictObject({
  range: insightsRangeSchema,
  total: cellSchema,
  byKind: z.array(keyCount),
  byStatus: z.array(keyCount),
  bySection: z.array(keyCount),
});

export type InsightsFeedback = z.infer<typeof insightsFeedbackSchema>;

// ─── One workspace (t-124) ───────────────────────────────────────────────────

/** The drill-down page: `/admin/insights/workspaces/{orgId}`. */
export const adminInsightsWorkspacePath = (orgId: string): string =>
  `${ADMIN_INSIGHTS_PATH}/workspaces/${encodeURIComponent(orgId)}`;

/** The drill-down route: `GET /api/v1/admin/insights/workspaces/{id}`. */
export const insightsWorkspaceEndpoint = (orgId: string): string =>
  `/api/v1/admin/insights/workspaces/${encodeURIComponent(orgId)}`;

/** An exact count: within one workspace nothing is hidden (owner ruling, 2026-11-29). */
const count = z.number().int().nonnegative();

/** A mean, to one decimal place, or `null` with nothing to go on. Never hidden within one workspace. */
const mean = z.number().nullable();

const workspaceLift = z.strictObject({
  comparisons: count,
  base: mean,
  draft: mean,
  lift: mean,
  improved: count,
});

export type WorkspaceLift = z.infer<typeof workspaceLift>;

const workspaceTotals = z.strictObject({
  reviews: z.strictObject({
    quick: count,
    full: count,
    focused: count,
    comparison: count,
    batch: count,
  } satisfies Record<ReviewKind, typeof count>),
  waysIn: z.strictObject({ app: count, api: count, mcp: count }),
  /** Reviews by how they ended. */
  ended: z.strictObject({ completed: count, partial: count, failed: count, cancelled: count }),
  /** Failed judges, across every review. */
  judgeFailures: count,
  rewrites: z.strictObject({ total: count, failed: count, coached: count }),
  comparisons: count,
  batches: count,
  shares: count,
  /** The counted actions (`InsightCount`): what leaves no row behind. */
  counted: z.strictObject({
    reportsOpened: count,
    pdfsDownloaded: count,
    coachingStarted: count,
    intakeRefused: count,
    refusals: z.strictObject({
      reviewCredits: count,
      reviewBudget: count,
      rewriteCredits: count,
      rewriteBudget: count,
    }),
    deleted: z.strictObject({ running: count, soon: count, later: count }),
    keptNowhere: count,
  }),
});

export type WorkspaceTotals = z.infer<typeof workspaceTotals>;

/**
 * `GET /api/v1/admin/insights/workspaces/{id}`: one workspace over the
 * range, read from the facts and counts, so its history outlives its own
 * purge. Exact counts, no person and no content: kinds, days, scores and the
 * names of the workspace and its projects. Reading a review still means
 * asking for support access.
 */
export const insightsWorkspaceSchema = z.strictObject({
  range: insightsRangeSchema,
  workspace: z.strictObject({
    id: z.string(),
    name: z.string(),
    /** When it was made, ISO 8601. */
    createdAt: z.iso.datetime(),
  }),
  /**
   * Its first and latest activity ever (not only in the range): any fact, or
   * any counted action (by its UTC day). ISO 8601; `null` with none.
   */
  firstActivity: z.iso.datetime().nullable(),
  lastActivity: z.iso.datetime().nullable(),
  totals: workspaceTotals,
  /**
   * Each UTC week the range touches (named by its Monday): reviews, rewrites,
   * comparisons and shares made that week, and the mean overall score of its
   * reviews that ended with one.
   */
  weeks: z.array(
    z.strictObject({
      week: day,
      reviews: count,
      rewrites: count,
      comparisons: count,
      shares: count,
      scored: count,
      meanScore: mean,
    })
  ),
  /** The score lift from its comparisons with an original: overall, and by project. */
  lift: z.strictObject({
    overall: workspaceLift,
    byProject: z.array(
      workspaceLift.extend({
        /**
         * The project, or `null` for comparisons made outside one. Its `name`
         * is `null` once the project is deleted: the facts keep only its id.
         */
        project: z.strictObject({ id: z.string(), name: z.string().nullable() }).nullable(),
      })
    ),
  }),
});

export type InsightsWorkspace = z.infer<typeof insightsWorkspaceSchema>;
