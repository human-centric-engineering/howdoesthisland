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
import { lockSubjects } from '@/lib/privacy/erased-subjects';
import { isForeignKeyFailure, isUniqueFailure } from '@/lib/app/assessments/prisma-errors';
import { requireOrgId } from '@/lib/tenancy/context';
import {
  MAX_LISTED_REPORTS,
  reportSectionSchema,
  type CreateFeedbackBody,
  type FeedbackKindWire,
  type FeedbackReportWire,
  type UpdateFeedbackBody,
} from '@/lib/app/feedback/wire';

export const KIND_TO_DB: Record<FeedbackKindWire, FeedbackKind> = {
  review: 'REVIEW',
  rewrite: 'REWRITE',
  request: 'REQUEST',
  bug: 'BUG',
  praise: 'PRAISE',
  other: 'OTHER',
};

export const KIND_FROM_DB: Record<FeedbackKind, FeedbackKindWire> = {
  REVIEW: 'review',
  REWRITE: 'rewrite',
  REQUEST: 'request',
  BUG: 'bug',
  PRAISE: 'praise',
  OTHER: 'other',
};

export const STATUS_FROM_DB: Record<FeedbackStatus, FeedbackReportWire['status']> = {
  NEW: 'new',
  TRIAGED: 'triaged',
  ACTIONED: 'actioned',
  WONT_DO: 'wont_do',
};

export const STATUS_TO_DB: Record<FeedbackReportWire['status'], FeedbackStatus> = {
  new: 'NEW',
  triaged: 'TRIAGED',
  actioned: 'ACTIONED',
  wont_do: 'WONT_DO',
};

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
    workspaceId: row.workspaceId,
    section: section.success ? section.data : null,
    item: row.item,
    // A review since deleted or purged takes its access with it: there is
    // nothing left to look at, whatever the flag still says.
    conversationId: row.conversationId,
    contextAccess: row.contextAccess && hasSomethingToShare(row),
    contextAccessChangedAt: row.contextAccessChangedAt?.toISOString() ?? null,
    status: STATUS_FROM_DB[row.status],
    createdAt: row.createdAt.toISOString(),
  };
}

/** Refuse a review, or a rewrite of it, that is not in `orgId`. */
export async function assertTargetInWorkspace(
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
 *
 * **Never behind an erasure's back.** Erasure scrubs the writer's reports and
 * then deletes them as a user; a report stored between the two would keep
 * their name with no one to link it to. So the write takes the writer's
 * erasure lock (shared, `lib/privacy/erased-subjects.ts`), which erasure takes
 * at the start of its transaction, and refuses an account whose erasure has
 * been asked for. Either the report commits first and erasure scrubs it, or
 * erasure has started and the report is refused.
 */
export async function createFeedback(
  userId: string,
  body: CreateFeedbackBody,
  /**
   * The conversation it came out of, and the summary the writer confirmed
   * there (t-116). One report per conversation: a second is refused (409).
   */
  conversation?: { id: string; summary: string }
): Promise<FeedbackReportWire> {
  const workspaceId = requireOrgId();
  if (body.assessmentId) {
    await assertTargetInWorkspace(workspaceId, body.assessmentId, body.rewriteId);
  }
  const contextAccess = body.contextAccess === true;
  const row = await prisma
    .$transaction(async (tx) => {
      await lockSubjects(tx, { userIds: [userId] }, { shared: true });
      const writer = await tx.user.findUnique({
        where: { id: userId },
        select: { erasureRequestedAt: true },
      });
      if (!writer || writer.erasureRequestedAt) throw new AccountBeingDeletedError();
      return tx.feedbackReport.create({
        data: {
          userId,
          workspaceId,
          kind: KIND_TO_DB[body.kind],
          message: body.message,
          assessmentId: body.assessmentId ?? null,
          rewriteId: body.rewriteId ?? null,
          section: body.section ?? null,
          item: body.item ?? null,
          namedReview: body.assessmentId !== undefined,
          contextAccess,
          contextAccessChangedAt: contextAccess ? new Date() : null,
          summary: conversation?.summary ?? null,
          conversationId: conversation?.id ?? null,
        },
      });
    })
    // The review, its rewrite or the workspace deleted since the check above:
    // the insert's foreign key refuses it, and it reads as not found.
    .catch((err: unknown) => {
      if (conversation && isUniqueFailure(err)) throw new FeedbackAlreadySentError();
      if (isForeignKeyFailure(err)) {
        throw new NotFoundError(
          conversation
            ? 'The conversation, review or workspace this feedback names no longer exists'
            : 'The review or workspace this feedback names no longer exists'
        );
      }
      throw err;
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
 * Whether a report still has something the team could see: its review, or
 * the conversation it came from. A grant on one with neither reads as off.
 */
export function hasSomethingToShare(
  row: Pick<FeedbackReport, 'assessmentId' | 'conversationId'>
): boolean {
  return row.assessmentId !== null || row.conversationId !== null;
}

/**
 * Grant or withdraw the team's access to what one of `userId`'s reports is
 * about: its review with the copy, the rewrite, and its conversation (t-118).
 * Setting what is already set changes nothing, including the date.
 *
 * **Granting a review is the workspace's to allow, so it is asked there.** A
 * writer may withdraw from anywhere, but grants on a report that names a
 * review only while acting in the workspace it came from (which the guard
 * entered only because they are still a member) and while the review is
 * there: someone who has left cannot open the workspace's review to the team.
 * A report with only a conversation (the conversation is the writer's own,
 * kept by the platform) can be granted from anywhere.
 */
export async function setContextAccess(
  userId: string,
  reportId: string,
  { contextAccess }: UpdateFeedbackBody
): Promise<FeedbackReportWire> {
  const row = await prisma.feedbackReport.findFirst({ where: { id: reportId, userId } });
  if (!row) throw new NotFoundError('Feedback not found');
  // Compared as the writer sees it: a grant with nothing left to share reads as off.
  const unchanged = toFeedbackWire(row).contextAccess === contextAccess;
  if (unchanged) return toFeedbackWire(row);
  if (contextAccess) await assertCanGrant(row);
  // `userId` in the where as well as the read: the write is the caller's
  // alone. A grant only while the report still names what it checked: a
  // review deleted since the check leaves the flag as it was.
  const { count } = await prisma.feedbackReport.updateMany({
    where: !contextAccess
      ? { id: reportId, userId }
      : row.conversationId !== null
        ? // A conversation is enough, so a review deleted meanwhile changes nothing.
          { id: reportId, userId, conversationId: { not: null } }
        : { id: reportId, userId, assessmentId: row.assessmentId ?? { not: null } },
    data: { contextAccess, contextAccessChangedAt: new Date() },
  });
  if (count === 0) {
    if (contextAccess) throw new NothingToShareError();
    throw new NotFoundError('Feedback not found');
  }
  const updated = await prisma.feedbackReport.findFirst({ where: { id: reportId, userId } });
  if (!updated) throw new NotFoundError('Feedback not found');
  return toFeedbackWire(updated);
}

/**
 * Refuse a grant with nothing to share, or one naming a review asked for
 * from outside its workspace or after the review is gone.
 */
async function assertCanGrant(row: FeedbackReport): Promise<void> {
  if (!hasSomethingToShare(row)) throw new NothingToShareError();
  if (row.assessmentId === null) return;
  if (row.workspaceId === null || row.workspaceId !== requireOrgId()) {
    throw new NotInReviewWorkspaceError();
  }
  const review = await prisma.assessment.findFirst({
    where: { id: row.assessmentId, orgId: row.workspaceId },
    select: { id: true },
  });
  // A review gone with its id not yet cleared still leaves the conversation,
  // when there is one, to share.
  if (!review && row.conversationId === null) throw new NothingToShareError();
}

/** 409 `FEEDBACK_ALREADY_SENT`: this conversation already made its report (t-116). */
export class FeedbackAlreadySentError extends APIError {
  constructor() {
    super('This conversation’s feedback has already been sent', 'FEEDBACK_ALREADY_SENT', 409);
    this.name = 'FeedbackAlreadySentError';
  }
}

/** 409 `NOT_IN_REVIEW_WORKSPACE`: grant access from the workspace the review is in. */
export class NotInReviewWorkspaceError extends APIError {
  constructor() {
    super(
      'Switch to the workspace this review is in to let the team see it',
      'NOT_IN_REVIEW_WORKSPACE',
      409
    );
    this.name = 'NotInReviewWorkspaceError';
  }
}

/** 403 `ACCOUNT_BEING_DELETED`: the writer's erasure has been asked for. */
export class AccountBeingDeletedError extends APIError {
  constructor() {
    super('This account is being deleted', 'ACCOUNT_BEING_DELETED', 403);
    this.name = 'AccountBeingDeletedError';
  }
}

/** 409 `NOTHING_TO_SHARE`: the report names no review that still exists, and came from no conversation. */
export class NothingToShareError extends APIError {
  constructor() {
    super(
      'This feedback is not about a review that still exists, nor from a conversation, so there is nothing to share',
      'NOTHING_TO_SHARE',
      409
    );
    this.name = 'NothingToShareError';
  }
}
