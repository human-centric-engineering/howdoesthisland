/**
 * Count the actions that leave no row behind (t-121, `.context/app/insights.md`).
 *
 * Some of the most useful signals about the product write nothing a figure
 * could later read: a quick scan, a file intake refused, a request refused
 * for credits or budget, a review deleted, a review kept nowhere, a report
 * opened, a PDF downloaded. Each adds one to its workspace's counter for the
 * UTC day (`InsightCount`): a metric and a count, with no person, no content
 * and no record of any one action. Owner ruling, 2026-11-29: count them,
 * anonymously, and say so in the privacy notice.
 *
 * **Counting never breaks the action.** {@link countAction} never throws: a
 * write that fails is logged and the action answers exactly as it would have.
 * It is awaited, so a serverless function does not stop before it lands.
 *
 * **One upsert per action.** The row for the workspace, day and metric is
 * made by the first action of the day and added to by the rest; the unique
 * index makes it one row however many arrive at once (Postgres's
 * `INSERT … ON CONFLICT`, which Prisma uses for an upsert on one unique key).
 *
 * **The quick scan has no workspace.** {@link countInstallAction} counts it
 * on the install org, entered as a public write is (`public-form`), whoever
 * is calling.
 */
import type { AssessmentStatus, InsightMetric } from '@prisma/client';
import { prisma } from '@/lib/db/client';
import { logger } from '@/lib/logging';
import { isIntakeRefusal } from '@/lib/app/intake/errors';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';
import { orgIdForCall, runAsOrg } from '@/lib/tenancy/context';

/**
 * A review deleted within this long of finishing counts as deleted soon
 * after it finished (`REVIEW_DELETED_SOON`): long enough to read the report
 * and decide, short enough that it was this result the writer did not want.
 */
export const DELETED_SOON_MS = 10 * 60 * 1000;

/** The UTC day `at` falls on, as a `@db.Date` column stores it. */
export function dayOf(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

async function add(orgId: string, metric: InsightMetric, now: Date): Promise<void> {
  const day = dayOf(now);
  await prisma.insightCount.upsert({
    where: { orgId_day_metric: { orgId, day, metric } },
    create: { orgId, day, metric, count: 1 },
    update: { count: { increment: 1 } },
  });
}

function logFailure(metric: InsightMetric, err: unknown): void {
  logger.warn('Insight count not written', {
    metric,
    error: err instanceof Error ? err.message : String(err),
  });
}

/**
 * Add one to `metric` for the workspace in context, today. Never throws: with
 * no workspace in context, or a write that fails, it logs and returns.
 */
export async function countAction(metric: InsightMetric, now = new Date()): Promise<void> {
  const orgId = orgIdForCall();
  if (!orgId) {
    logger.warn('Insight count with no workspace in context; not counted', { metric });
    return;
  }
  await countActionFor(orgId, metric, now);
}

/**
 * Add one to `metric` for `orgId`, today: for a caller that already names the
 * workspace (a budget check is handed its `orgId`), so the count goes where
 * the action did whatever the context says. Never throws.
 */
export async function countActionFor(
  orgId: string,
  metric: InsightMetric,
  now = new Date()
): Promise<void> {
  try {
    await add(orgId, metric, now);
  } catch (err) {
    logFailure(metric, err);
  }
}

/** Add one to `metric` on the install org, today: for an action with no workspace. Never throws. */
export async function countInstallAction(metric: InsightMetric, now = new Date()): Promise<void> {
  try {
    await runAsOrg(INSTALL_ORG_ID, () => add(INSTALL_ORG_ID, metric, now), {
      source: 'public-form',
      role: null,
    });
  } catch (err) {
    logFailure(metric, err);
  }
}

/** The statuses a review ends with a report in: what "soon after it finished" is about. */
const WITH_REPORT: ReadonlySet<AssessmentStatus> = new Set(['COMPLETED', 'PARTIAL']);

/**
 * Which delete metric a review's delete counts under: still running (not
 * ended), within {@link DELETED_SOON_MS} of its report being ready, or
 * otherwise (later, or it ended failed or cancelled, with no report to
 * turn down).
 */
export function deletedMetric(
  row: { status: AssessmentStatus; completedAt: Date | null },
  ended: boolean,
  now: Date
): InsightMetric {
  if (!ended) return 'REVIEW_DELETED_RUNNING';
  return WITH_REPORT.has(row.status) &&
    row.completedAt &&
    now.getTime() - row.completedAt.getTime() <= DELETED_SOON_MS
    ? 'REVIEW_DELETED_SOON'
    : 'REVIEW_DELETED_LATER';
}

/**
 * Run `read`, counting `INTAKE_REFUSED` when intake refuses the file or page
 * it reads ({@link isIntakeRefusal}); what `read` throws is thrown as it was.
 */
export async function countingIntakeRefusal<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (isIntakeRefusal(err)) await countAction('INTAKE_REFUSED');
    throw err;
  }
}
