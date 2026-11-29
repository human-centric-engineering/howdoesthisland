/**
 * Feedback reports, the writer's side (t-114, `.context/app/feedback.md`):
 * send one, list your own, and grant or withdraw the team's access to the
 * review behind one.
 *
 * **Scoped by `userId` here, every time.** A report has no `orgId`, so row
 * isolation does not narrow it: every read and write below names the caller,
 * and another writer's report reads as not found.
 *
 * **A review or rewrite named must be the workspace's.** The report records
 * the workspace the writer sent it from, and the review it names is read in
 * that workspace, so a review id from elsewhere is refused as not found.
 */
import type { FeedbackKind, FeedbackReport, FeedbackStatus } from '@prisma/client';
import { APIError, NotFoundError } from '@/lib/api/errors';
import { prisma } from '@/lib/db/client';
import { requireOrgId } from '@/lib/tenancy/context';
import {
  reportSectionSchema,
  type CreateFeedbackBody,
  type FeedbackKindWire,
  type FeedbackReportWire,
  type UpdateFeedbackBody,
} from '@/lib/app/feedback/wire';

const KIND_TO_DB: Record<FeedbackKindWire, FeedbackKind> = {
  review: 'REVIEW',
  rewrite: 'REWRITE',
  request: 'REQUEST',
  bug: 'BUG',
  praise: 'PRAISE',
  other: 'OTHER',
};

const KIND_FROM_DB: Record<FeedbackKind, FeedbackKindWire> = {
  REVIEW: 'review',
  REWRITE: 'rewrite',
  REQUEST: 'request',
  BUG: 'bug',
  PRAISE: 'praise',
  OTHER: 'other',
};

const STATUS_FROM_DB: Record<FeedbackStatus, FeedbackReportWire['status']> = {
  NEW: 'new',
  TRIAGED: 'triaged',
  ACTIONED: 'actioned',
  WONT_DO: 'wont_do',
};

/** The most reports a writer may list at once, newest first. */
export const MAX_LISTED_REPORTS = 200;

/** A stored report, as its writer sees it. */
export function toFeedbackWire(row: FeedbackReport): FeedbackReportWire {
  const section = reportSectionSchema.safeParse(row.section);
  return {
    id: row.id,
    kind: KIND_FROM_DB[row.kind],
    message: row.message,
    summary: row.summary,
    assessmentId: row.assessmentId,
    rewriteId: row.rewriteId,
    section: section.success ? section.data : null,
    item: row.item,
    reviewAccess: row.reviewAccess,
    reviewAccessChangedAt: row.reviewAccessChangedAt?.toISOString() ?? null,
    status: STATUS_FROM_DB[row.status],
    createdAt: row.createdAt.toISOString(),
  };
}

/** Refuse a review, or a rewrite of it, that is not in `orgId`. */
async function assertTargetInWorkspace(
  orgId: string,
  assessmentId: string,
  rewriteId: string | undefined
): Promise<void> {
  const assessment = await prisma.assessment.findFirst({
    where: { id: assessmentId, orgId },
    select: { id: true },
  });
  if (!assessment) throw new NotFoundError('Assessment not found');
  if (rewriteId === undefined) return;
  const rewrite = await prisma.rewrite.findFirst({
    where: { id: rewriteId, assessmentId, orgId },
    select: { id: true },
  });
  if (!rewrite) throw new NotFoundError('Rewrite not found');
}

/**
 * Store what `userId` sent from the workspace the guard entered. Review
 * access is off unless the body grants it.
 */
export async function createFeedback(
  userId: string,
  body: CreateFeedbackBody
): Promise<FeedbackReportWire> {
  const workspaceId = requireOrgId();
  if (body.assessmentId) {
    await assertTargetInWorkspace(workspaceId, body.assessmentId, body.rewriteId);
  }
  const reviewAccess = body.reviewAccess === true;
  const row = await prisma.feedbackReport.create({
    data: {
      userId,
      workspaceId,
      kind: KIND_TO_DB[body.kind],
      message: body.message,
      assessmentId: body.assessmentId ?? null,
      rewriteId: body.rewriteId ?? null,
      section: body.section ?? null,
      item: body.item ?? null,
      reviewAccess,
      reviewAccessChangedAt: reviewAccess ? new Date() : null,
    },
  });
  return toFeedbackWire(row);
}

/** The reports `userId` sent, from any workspace, newest first. */
export async function listOwnFeedback(userId: string): Promise<FeedbackReportWire[]> {
  const rows = await prisma.feedbackReport.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: MAX_LISTED_REPORTS,
  });
  return rows.map(toFeedbackWire);
}

/**
 * Grant or withdraw the team's access to the review behind one of `userId`'s
 * reports. A report with no review cannot be granted it (it would grant
 * nothing). Setting what is already set changes nothing, including the date.
 */
export async function setReviewAccess(
  userId: string,
  reportId: string,
  { reviewAccess }: UpdateFeedbackBody
): Promise<FeedbackReportWire> {
  const row = await prisma.feedbackReport.findFirst({ where: { id: reportId, userId } });
  if (!row) throw new NotFoundError('Feedback not found');
  if (row.reviewAccess === reviewAccess) return toFeedbackWire(row);
  if (reviewAccess && row.assessmentId === null) {
    throw new NoReviewToShareError();
  }
  // `userId` in the where as well as the read: the write is the caller's alone.
  const { count } = await prisma.feedbackReport.updateMany({
    where: { id: reportId, userId },
    data: { reviewAccess, reviewAccessChangedAt: new Date() },
  });
  if (count === 0) throw new NotFoundError('Feedback not found');
  const updated = await prisma.feedbackReport.findFirst({ where: { id: reportId, userId } });
  if (!updated) throw new NotFoundError('Feedback not found');
  return toFeedbackWire(updated);
}

/** 409 `NO_REVIEW_TO_SHARE`: the report names no review, or its review is gone. */
export class NoReviewToShareError extends APIError {
  constructor() {
    super(
      'This feedback is not about a review that still exists, so there is nothing to share',
      'NO_REVIEW_TO_SHARE',
      409
    );
    this.name = 'NoReviewToShareError';
  }
}
