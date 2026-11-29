/**
 * When a review is settled: no run can still write to it (t-26, t-120).
 *
 * The retention purge deletes only settled reviews, and Insights records a
 * review's fact only once it is settled, so a fact is never written from a
 * review whose last judges are still landing. One rule, so the two cannot
 * disagree about which rows are final.
 */
import type { AssessmentStatus, Prisma } from '@prisma/client';
import { CHARGE_SWEEP_MS } from '@/lib/app/assessments/limits';

/** Statuses whose rows a run may still be reading or writing. */
const LIVE: AssessmentStatus[] = ['QUEUED', 'RUNNING'];

/**
 * A `where` for an assessment no run can still write to: not live, and either
 * holding no lease (every final state but a cancel with judges out clears it)
 * or ended (`completedAt`, which a cancel sets) more than `CHARGE_SWEEP_MS` ago.
 */
export const settled = (now: Date): Prisma.AssessmentWhereInput => ({
  status: { notIn: LIVE },
  OR: [
    { leaseExpiresAt: null },
    // A cancel whose lease is still set is not charged yet: the recovery job
    // charges it and clears the lease (t-58). A day on, it never will.
    { completedAt: { lt: new Date(now.getTime() - CHARGE_SWEEP_MS) } },
  ],
});
