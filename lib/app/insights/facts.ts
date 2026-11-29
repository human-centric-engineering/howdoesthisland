/**
 * Record what each finished review, rewrite, comparison, batch and share
 * leaves behind for the Insights page (t-120, `.context/app/insights.md`).
 *
 * The page's figures cannot be read from the rows themselves: a workspace's
 * retention purge deletes its reviews after as little as a day, and a writer
 * can delete one at any time, so a chart read from `Assessment` would shrink
 * every night. Each source row gets one `InsightFact` instead, holding only
 * its kind, when, the way in, the scores and the model version: no copy, no
 * judge reply, no person. The fact's link to its row is SET NULL when the row
 * goes, so the fact stays.
 *
 * **Exactly once, with no lock.** A row is recorded only while it has no fact
 * (`insightFact: null`), and each fact's source column is unique, so two
 * passes at once (two instances, or the tick beside a purge) write one fact:
 * the second insert is skipped (`skipDuplicates`). A fact is never updated,
 * and a pass with nothing new writes nothing.
 *
 * **Only final rows.** A review is recorded once it is settled (`settled`,
 * the rule the purge deletes by: ended, and no judge still landing on a
 * cancel), a rewrite once it has completed or failed, and a comparison or
 * batch once none of its reviews is still queued or running. A share is
 * recorded as it is made.
 *
 * **What a writer deletes is recorded as it stands.** A review that has ended
 * is recorded as it goes, settled or not, since nothing will settle it later.
 * A comparison or batch is recorded as it goes even with reviews still
 * running, with the scores it has, since its row is about to be gone. A review
 * deleted while it runs is not recorded here: deleting is counted where it
 * happens (t-121). The kind of set a review was run for is on the review
 * (`madeFor`), so it survives its set's delete.
 *
 * **Who calls it.**
 * - The tick, hourly per workspace (`lib/app/jobs.ts`): everything final not
 *   yet recorded. The first pass over a workspace is its backfill.
 * - The retention purge, before it deletes anything (`purgeExpiredContent`),
 *   so a row cannot age out between two ticks unrecorded.
 * - Deleting a review, a comparison or a batch, for that row and what goes
 *   with it.
 *
 * Runs in the workspace's scope (`requireOrgId`).
 */
import { z } from 'zod';
import type { AssessmentSetKind, AssessmentStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/client';
import { requireOrgId } from '@/lib/tenancy/context';
import { logger } from '@/lib/logging';
import { scoresOf } from '@/lib/app/assessments/scores';
import { settled } from '@/lib/app/assessments/settled';

/** Rows read per round in a full pass. */
export const FACTS_BATCH = 500;

/** A review that has ended (a delete records one as it stands). */
const ENDED: AssessmentStatus[] = ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'];
/** A review whose run can still change it. */
const LIVE: AssessmentStatus[] = ['QUEUED', 'RUNNING'];

/**
 * Which rows a pass looks at: the whole workspace, or rows about to be
 * deleted and what goes with them. A scoped pass is a delete's.
 */
export interface FactsScope {
  /** Reviews being deleted, with their rewrites and shares (which go with them) and the sets they are in. */
  assessmentIds?: string[];
  /** Comparisons or batches being deleted, all of `setKind`. */
  setIds?: string[];
  /**
   * The kind the delete is for: a set of another kind is not the one being
   * deleted (its delete answers 404), so it is not recorded early.
   */
  setKind?: AssessmentSetKind;
}

/** How many facts a pass wrote, by kind. */
export interface FactsRecorded {
  reviews: number;
  rewrites: number;
  sets: number;
  shares: number;
}

const appealsSchema = z.object({
  scores: z.object({
    ethos: z.number(),
    pathos: z.number(),
    logos: z.number(),
    kairos: z.number(),
  }),
});

/** The four appeal scores a result carries, or null for one with none (a failed run). */
export function appealsOf(
  result: unknown
): { ethos: number; pathos: number; logos: number; kairos: number } | null {
  const parsed = appealsSchema.safeParse(result);
  if (!parsed.success) return null;
  const { ethos, pathos, logos, kairos } = parsed.data.scores;
  return { ethos, pathos, logos, kairos };
}

/**
 * Json for an optional column: left out when there is none, which a create
 * writes as SQL NULL. (`Prisma.DbNull` is a runtime value `lib/app` does not
 * import, as `rewrites/recover.ts` notes.)
 */
function json(value: Prisma.InputJsonObject | null): Prisma.InputJsonObject | undefined {
  return value ?? undefined;
}

/**
 * Record the facts of every final row in `scope` (or the whole workspace)
 * that has none yet. Idempotent.
 */
export async function recordInsightFacts(
  scope?: FactsScope,
  now: Date = new Date()
): Promise<FactsRecorded> {
  const orgId = requireOrgId();
  const reviews = await recordReviews(orgId, scope, now);
  const rewrites = await recordRewrites(orgId, scope);
  const shares = await recordShares(orgId, scope);
  const sets = await recordSets(orgId, scope);
  return { reviews, rewrites, sets, shares };
}

/**
 * Record the facts of rows a writer is about to delete: a review (with its
 * rewrites and shares, which go with it, and the sets it is in), or a
 * comparison or batch. A failure is logged and swallowed: the writer asked
 * for the delete, and it goes ahead.
 */
export async function recordFactsBeforeDelete(scope: FactsScope): Promise<void> {
  try {
    await recordInsightFacts(scope);
  } catch (err) {
    logger.error('Insights: could not record facts before a delete; deleting anyway', {
      ...scope,
      err,
    });
  }
}

/**
 * Run `round` until it reads less than a batch, or (scoped) once. Each round
 * reads only rows with no fact, so it moves on whoever recorded the last
 * round's rows: this pass, or another beside it whose insert this one's
 * skipped. Stopping on a round that wrote nothing would end a backfill early
 * whenever another pass got there first, and the purge after it would delete
 * rows neither had reached.
 */
async function inRounds(scoped: boolean, round: () => Promise<[read: number, wrote: number]>) {
  let total = 0;
  for (;;) {
    const [read, wrote] = await round();
    total += wrote;
    if (scoped || read < FACTS_BATCH) return total;
  }
}

async function recordReviews(
  orgId: string,
  scope: FactsScope | undefined,
  now: Date
): Promise<number> {
  if (scope && !scope.assessmentIds?.length) return 0;
  return inRounds(scope !== undefined, async () => {
    const rows = await prisma.assessment.findMany({
      where: {
        orgId,
        insightFact: null,
        // Being deleted: as it stands, once ended. Otherwise once settled.
        ...(scope ? { id: { in: scope.assessmentIds }, status: { in: ENDED } } : settled(now)),
      },
      select: {
        id: true,
        status: true,
        requestedVia: true,
        profile: true,
        frameworkVersionId: true,
        projectId: true,
        result: true,
        errorCode: true,
        createdAt: true,
        completedAt: true,
        madeFor: true,
        judgeRuns: { where: { status: 'FAILED' }, select: { id: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: FACTS_BATCH,
    });
    if (rows.length === 0) return [0, 0];
    const { count } = await prisma.insightFact.createMany({
      data: rows.map((row) => ({
        orgId,
        kind: 'REVIEW' as const,
        assessmentId: row.id,
        occurredAt: row.createdAt,
        finishedAt: row.completedAt,
        status: row.status,
        via: row.requestedVia,
        profile: row.profile,
        setKind: row.madeFor,
        frameworkVersionId: row.frameworkVersionId,
        projectId: row.projectId,
        overall: scoresOf(row.result).overall,
        appeals: json(appealsOf(row.result)),
        judgeFailures: row.judgeRuns.length,
        errorCode: row.errorCode,
      })),
      skipDuplicates: true,
    });
    return [rows.length, count];
  });
}

async function recordRewrites(orgId: string, scope?: FactsScope): Promise<number> {
  if (scope && !scope.assessmentIds?.length) return 0;
  return inRounds(scope !== undefined, async () => {
    const rows = await prisma.rewrite.findMany({
      where: {
        orgId,
        insightFact: null,
        // Being deleted with its review: as it stands, running or not, since
        // it goes with the review. Otherwise once it has ended.
        ...(scope
          ? { assessmentId: { in: scope.assessmentIds } }
          : { status: { in: ['COMPLETED' as const, 'FAILED' as const] } }),
      },
      select: {
        id: true,
        assessmentId: true,
        status: true,
        focus: true,
        errorCode: true,
        createdAt: true,
        completedAt: true,
      },
      orderBy: { createdAt: 'asc' },
      take: FACTS_BATCH,
    });
    if (rows.length === 0) return [0, 0];
    const coachedFrom = await firstCoachingFacts(
      orgId,
      rows.map((r) => r.assessmentId)
    );
    const { count } = await prisma.insightFact.createMany({
      data: rows.map((row) => {
        const first = coachedFrom.get(row.assessmentId);
        return {
          orgId,
          kind: 'REWRITE' as const,
          rewriteId: row.id,
          occurredAt: row.createdAt,
          finishedAt: row.completedAt,
          status: row.status,
          focus: row.focus,
          errorCode: row.errorCode,
          coached: first !== undefined && first <= row.createdAt,
        };
      }),
      skipDuplicates: true,
    });
    return [rows.length, count];
  });
}

/**
 * When each review's first coaching fact was saved: a rewrite made after one
 * is a coached rewrite (`.context/app/insights.md`). A rewrite row records no
 * coaching of its own.
 */
async function firstCoachingFacts(orgId: string, assessmentIds: string[]) {
  const facts = await prisma.coachingFact.groupBy({
    by: ['sourceAssessmentId'],
    where: { orgId, sourceAssessmentId: { in: [...new Set(assessmentIds)] } },
    _min: { createdAt: true },
  });
  const first = new Map<string, Date>();
  for (const f of facts) {
    if (f.sourceAssessmentId && f._min.createdAt) first.set(f.sourceAssessmentId, f._min.createdAt);
  }
  return first;
}

async function recordShares(orgId: string, scope?: FactsScope): Promise<number> {
  if (scope && !scope.assessmentIds?.length) return 0;
  return inRounds(scope !== undefined, async () => {
    const rows = await prisma.reportShare.findMany({
      where: {
        orgId,
        insightFact: null,
        ...(scope ? { assessmentId: { in: scope.assessmentIds } } : {}),
      },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: FACTS_BATCH,
    });
    if (rows.length === 0) return [0, 0];
    const { count } = await prisma.insightFact.createMany({
      data: rows.map((row) => ({
        orgId,
        kind: 'SHARE' as const,
        shareId: row.id,
        occurredAt: row.createdAt,
      })),
      skipDuplicates: true,
    });
    return [rows.length, count];
  });
}

async function recordSets(orgId: string, scope?: FactsScope): Promise<number> {
  // Ended: none of its reviews can still change.
  const ended: Prisma.AssessmentSetWhereInput = {
    members: { none: { assessment: { status: { in: LIVE } } } },
  };
  let which: Prisma.AssessmentSetWhereInput;
  if (scope?.setIds?.length) {
    // Being deleted: as it stands, running or not, since the row is about to go.
    which = { id: { in: scope.setIds }, ...(scope.setKind ? { kind: scope.setKind } : {}) };
  } else if (scope?.assessmentIds?.length) {
    // A review in it is being deleted: the set stays, so only once it has ended.
    which = { AND: [ended, { members: { some: { assessmentId: { in: scope.assessmentIds } } } }] };
  } else if (scope) {
    return 0;
  } else {
    which = ended;
  }
  return inRounds(scope !== undefined, async () => {
    const rows = await prisma.assessmentSet.findMany({
      where: { orgId, insightFact: null, ...which },
      select: {
        id: true,
        kind: true,
        projectId: true,
        frameworkVersionId: true,
        createdAt: true,
        members: {
          select: {
            reused: true,
            assessment: { select: { status: true, result: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: FACTS_BATCH,
    });
    if (rows.length === 0) return [0, 0];
    const { count } = await prisma.insightFact.createMany({
      data: rows.map((row) => ({
        orgId,
        kind: row.kind,
        setId: row.id,
        occurredAt: row.createdAt,
        frameworkVersionId: row.frameworkVersionId,
        projectId: row.projectId,
        members: row.members.length,
        ...(row.kind === 'COMPARISON' ? lift(row.members) : {}),
      })),
      skipDuplicates: true,
    });
    return [rows.length, count];
  });
}

interface MemberScores {
  reused: boolean;
  assessment: { status: AssessmentStatus; result: Prisma.JsonValue } | null;
}

/** A comparison fact's lift columns. */
export interface Lift {
  overall: number | null;
  appeals: Prisma.InputJsonObject | undefined;
  baseOverall: number | null;
  baseAppeals: Prisma.InputJsonObject | undefined;
}

/**
 * A comparison's score lift: the original's scores (the review that joined as
 * it was, Review this draft's, t-84) and the best-scoring new draft's. Either
 * is null when there is none: a comparison of new drafts only has no
 * original, and one whose original was purged first has lost it.
 */
export function lift(members: MemberScores[]): Lift {
  const scored = members.flatMap((m) => {
    const overall = m.assessment ? scoresOf(m.assessment.result).overall : null;
    return overall === null || !m.assessment
      ? []
      : [{ reused: m.reused, overall, appeals: appealsOf(m.assessment.result) }];
  });
  const base = scored.find((m) => m.reused) ?? null;
  const best = scored.filter((m) => !m.reused).sort((a, b) => b.overall - a.overall)[0] ?? null;
  return {
    overall: best?.overall ?? null,
    appeals: json(best?.appeals ?? null),
    baseOverall: base?.overall ?? null,
    baseAppeals: json(base?.appeals ?? null),
  };
}
