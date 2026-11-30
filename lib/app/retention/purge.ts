/**
 * Purge what the current workspace keeps past its retention (t-26, D10).
 *
 * The maintenance tick runs this once a day per workspace (`lib/app/jobs.ts`).
 * The windows are read from `settings.app` (`./settings.ts`). Each pass:
 *
 * 1. **with a content window**: deletes the assessments created before it,
 *    with their judge runs and replies (FK cascade); then the content created
 *    and last updated before it that no assessment is left on. A content row
 *    a newer assessment still uses stays until that one ages out too, so a
 *    purge never takes an assessment inside the window with it. `updatedAt`
 *    is what makes that hold for an upload a batch claims as this runs
 *    (t-102, `claimUpload`): the delete's "no assessment" reads the rows as
 *    they were when it started, but Postgres re-checks the row's own columns
 *    after waiting on the claim's lock, and the claim has moved `updatedAt`.
 * 2. **always**: deletes judge replies (`JudgeReply`) older than the reply
 *    window, 30 days unless the workspace set another. The judge run keeps
 *    its status, model, cost, tokens and timing, and the assessment's
 *    assembled `result` is what everything reads once it is final.
 *
 * Assessments still `QUEUED` or `RUNNING` are left alone, and so are their
 * judges' replies: a run re-driven by the recovery job reads its finished
 * judges' replies back. So is a `CANCELLED` one that may still have judges
 * in flight: they can land on it after the cancel (`saveJudgeRun`). A lease
 * that ran out is no guide, because a renewal can fail while the run lives
 * (the run renews a cancelled one until its judges land, `run.ts`). One is taken once its judges have all landed
 * (`freePlace` clears the lease, as does the recovery job's charge of one
 * whose run died, t-58) or `CHARGE_SWEEP_MS` after the cancel, past any
 * judge's timeout and retries and the recovery job's charge. The recovery job
 * finishes or fails the live ones, and a later pass takes them. So is one
 * with a rewrite still `RUNNING` (t-81): the cascade would take the rewrite
 * with it mid-call. Once the rewrite ends, or recovery fails it, a later pass
 * takes them both.
 *
 * A comparison of drafts (t-87) is not purged with a review: the review's
 * draft keeps its place in the set, read as purged (the member's link is SET
 * NULL). The set itself goes once it is past the content window and none of
 * its drafts has a review left, so a comparison inside the window, or with
 * a draft still inside it, is kept and reads what is left.
 *
 * An assessment's cached report PDFs (t-31, `lib/app/reports/pdf/cache.ts`)
 * are deleted before its row. One whose files storage would not delete is
 * kept for the next pass, so a PDF never outlives its window with nothing
 * left to find it by. They are swept once more after the rows go, for a
 * render that raced the purge (`sweepReportPdfs`). This runs in batches of
 * {@link PURGE_BATCH}, and only where storage can cache PDFs at all;
 * elsewhere expired assessments go in one `deleteMany`, as before.
 *
 * Before deleting anything under the content window it records the Insights
 * facts of what it is about to take (t-120, `lib/app/insights/facts.ts`), so
 * the figures for a period stay the same once its reviews are gone.
 *
 * An unreadable stored window purges nothing on it (`./settings.ts`).
 *
 * Idempotent: a second pass finds nothing older than either window, and
 * changes nothing.
 */
import { settled } from '@/lib/app/assessments/settled';
import { prisma } from '@/lib/db/client';
import { requireOrgId } from '@/lib/tenancy/context';
import { logger } from '@/lib/logging';
import { readWorkspaceSettings } from '@/lib/app/retention/settings';
import type { Prisma } from '@prisma/client';
import { deleteReportPdfs, reportPdfStore, sweepReportPdfs } from '@/lib/app/reports/pdf/cache';
import { recordInsightFacts } from '@/lib/app/insights/facts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PurgeResult {
  /** Assessments deleted past the content window (their judge runs went with them). */
  assessments: number;
  /** Content rows deleted past the content window. */
  contents: number;
  /** Comparisons past the content window with no review left (their drafts' places went with them). */
  comparisons: number;
  /** Judge replies deleted past the reply window. */
  replies: number;
}

export async function purgeExpiredContent(now: Date = new Date()): Promise<PurgeResult> {
  const orgId = requireOrgId();
  // `Org` is a system model: this read needs no tenant scope.
  const org = await prisma.org.findUnique({ where: { id: orgId }, select: { settings: true } });
  const windows = readWorkspaceSettings(org?.settings ?? null, orgId);
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);

  let assessments = 0;
  let contents = 0;
  let comparisons = 0;
  if (windows.retention) {
    const recorded = await recordFactsFirst(orgId, now);
    const cutoff = before(windows.retention.days);
    const expired = {
      orgId,
      createdAt: { lt: cutoff },
      ...settled(now),
      // Its rewrites go with it (FK cascade): not while one runs (t-81),
      // and (below) not one whose fact is not written yet.
      rewrites: recorded ? REWRITES_RECORDED : { none: { status: 'RUNNING' as const } },
      // Once the facts pass has run, only what it recorded (t-120): a review,
      // rewrite or share that settled or was made after it is kept for the
      // next pass, rather than deleted with no fact.
      ...(recorded ? FACT_RECORDED : {}),
    };
    assessments = reportPdfStore(orgId)
      ? await purgeWithReportPdfs(orgId, expired)
      : // No store that caches PDFs: there are no files to remove first.
        (await prisma.assessment.deleteMany({ where: expired })).count;
    ({ count: contents } = await prisma.content.deleteMany({
      where: {
        orgId,
        createdAt: { lt: cutoff },
        updatedAt: { lt: cutoff },
        assessments: { none: {} },
      },
    }));
    ({ count: comparisons } = await prisma.assessmentSet.deleteMany({
      where: {
        orgId,
        createdAt: { lt: cutoff },
        members: { none: { assessmentId: { not: null } } },
      },
    }));
  }

  let replies = 0;
  if (windows.judgeReplyRetention) {
    ({ count: replies } = await prisma.judgeReply.deleteMany({
      where: {
        orgId,
        createdAt: { lt: before(windows.judgeReplyRetention.days) },
        judgeRun: { assessment: settled(now) },
      },
    }));
  }

  return { assessments, contents, comparisons, replies };
}

/**
 * Record the Insights facts of every final row before any goes (t-120), so a
 * review cannot age out between two of the tick's passes unrecorded: with a
 * one-day window it would, and that day's figures would be lost. A pass that
 * fails is logged and the purge goes ahead: the workspace's retention is a
 * promise to it, and the figures are ours.
 */
async function recordFactsFirst(orgId: string, now: Date): Promise<boolean> {
  try {
    await recordInsightFacts(undefined, now);
    return true;
  } catch (err) {
    logger.error('Retention purge: could not record insight facts first; purging anyway', {
      orgId,
      err,
    });
    return false;
  }
}

/**
 * An assessment whose Insights facts are all written: its own, and those of
 * the rewrites and shares that go with it. Checked in the delete itself, so
 * nothing recorded-or-not can change between the check and the delete.
 */
const REWRITES_RECORDED = {
  none: { OR: [{ status: 'RUNNING' as const }, { insightFact: null }] },
} satisfies Prisma.RewriteListRelationFilter;

const FACT_RECORDED = {
  insightFact: { isNot: null },
  shares: { none: { insightFact: null } },
} satisfies Prisma.AssessmentWhereInput;

/** Expired assessments taken per round when their PDFs go first. */
export const PURGE_BATCH = 500;

type ExpiredWhere = Prisma.AssessmentWhereInput;

/**
 * Delete expired assessments a batch at a time, each one's cached PDFs
 * before its row. An assessment whose files storage refused is kept for the
 * next pass and left out of later batches. A batch in which nothing could be
 * cleared ends the pass: storage is down, and trying every remaining row
 * would only fail the same way.
 */
async function purgeWithReportPdfs(orgId: string, expired: ExpiredWhere): Promise<number> {
  const kept: string[] = [];
  let deleted = 0;
  for (;;) {
    const batch = await prisma.assessment.findMany({
      where: kept.length > 0 ? { ...expired, id: { notIn: kept } } : expired,
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: PURGE_BATCH,
    });
    if (batch.length === 0) break;
    const cleared = await withoutReportPdfs(orgId, batch, kept);
    if (cleared.length === 0) break;
    deleted += (await prisma.assessment.deleteMany({ where: { ...expired, id: { in: cleared } } }))
      .count;
    await sweepReportPdfs(orgId, cleared);
    if (batch.length < PURGE_BATCH) break;
  }
  return deleted;
}

/**
 * Delete each assessment's cached report PDFs, and return the ids whose files
 * are gone. One storage refused goes into `kept` and is logged, so its row
 * stays for the next pass.
 */
async function withoutReportPdfs(
  orgId: string,
  rows: { id: string }[],
  kept: string[]
): Promise<string[]> {
  const cleared: string[] = [];
  for (const { id } of rows) {
    try {
      await deleteReportPdfs(orgId, id);
      cleared.push(id);
    } catch (err) {
      kept.push(id);
      logger.warn('Retention purge: kept an assessment whose report PDFs could not be deleted', {
        assessmentId: id,
        err,
      });
    }
  }
  return cleared;
}
