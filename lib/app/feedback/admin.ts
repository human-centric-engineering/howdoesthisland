/**
 * The feedback inbox (t-117, `.context/app/feedback.md`): every writer's
 * reports for platform admins, filtered, and moving a report's status.
 *
 * **Read as the system.** `FeedbackReport` has no `orgId`, so row isolation
 * does not narrow it, but what the inbox shows beside it does: the workspace's
 * name (`Org`), and the framework version of the review it names, read
 * through `Assessment`, which is a workspace's and isolated. The framework
 * version filter joins it too. So the whole read runs in `runAsSystem`; the
 * routes are `withAdminAuth`, platform admins only.
 *
 * **Never the review's content.** Of the review a report names, only its
 * framework version is selected. What the review said is shown only with the
 * writer's agreement, and that is t-118's.
 *
 * **Calibration candidates (t-119, owner 2026-11-29).** The team marks a
 * disputed review as a candidate case, with a note on what the judges should
 * have said, only while it can see that review. The mark stays if the writer
 * later withdraws, and reads as no longer shared. It holds none of the
 * review: a case is written by hand, in the team's own words
 * (`.context/app/calibration.md`).
 */
import type { AssessmentStatus, FeedbackReport, Prisma } from '@prisma/client';
import { APIError, NotFoundError } from '@/lib/api/errors';
import { assertCurrentVersion, recordVersion } from '@/lib/api/record-version';
import { prisma } from '@/lib/db/client';
import { runAsSystem } from '@/lib/tenancy/context';
import { likeLiteral } from '@/lib/app/credits/admin';
import { reportContext } from '@/lib/app/feedback/context';
import {
  hasSomethingToShare,
  KIND_FROM_DB,
  KIND_TO_DB,
  STATUS_FROM_DB,
  STATUS_TO_DB,
} from '@/lib/app/feedback/reports';
import {
  ADMIN_FEEDBACK_LIST_LIMIT,
  reportSectionSchema,
  type AdminFeedbackList,
  type AdminFeedbackQuery,
  type AdminFeedbackReport,
  type MarkCandidateBody,
  type UpdateFeedbackStatusBody,
} from '@/lib/app/feedback/wire';

/**
 * What the inbox reads of a report's review: its framework version, and
 * whether it has its report yet (status and completion date, t-119), and
 * nothing else.
 */
const WITH_FRAMEWORK_VERSION = {
  assessment: {
    select: {
      status: true,
      completedAt: true,
      frameworkVersion: {
        select: { id: true, version: true, framework: { select: { name: true } } },
      },
    },
  },
} satisfies Prisma.FeedbackReportInclude;

type InboxRow = FeedbackReport & {
  assessment: {
    status: AssessmentStatus;
    completedAt: Date | null;
    frameworkVersion: { id: string; version: string; framework: { name: string } };
  } | null;
};

/**
 * Whether a review has its report, as far as its status and completion date
 * say: finished, fully or in part. The candidate route also needs the report
 * to read (`shareableAssessment`), which a finished review almost always has.
 */
function hasReport(review: NonNullable<InboxRow['assessment']>): boolean {
  return (
    (review.status === 'COMPLETED' || review.status === 'PARTIAL') && review.completedAt !== null
  );
}

/** A framework version as the inbox names it: `Persuasion 0.6.0`. */
function versionLabel(version: { version: string; framework: { name: string } }): string {
  return `${version.framework.name} ${version.version}`;
}

/**
 * Whether a report named a review when it was sent, recorded then
 * (`namedReview`, t-118), so a review since deleted or purged reads as no
 * longer available rather than as never named.
 */
function namedAReview(row: FeedbackReport): boolean {
  return row.assessmentId !== null || row.namedReview;
}

/** What the inbox reads beside the reports: workspace names, and who is still a member. */
interface Beside {
  workspaces: Map<string, string>;
  /** `orgId:userId` of each writer still a member of the workspace their report came from. */
  members: Set<string>;
}

/**
 * Whether the team can see the review a report names, as far as the inbox
 * can tell without reading it: the writer agreed, has not been erased and is
 * still in the workspace, and the review is still there with its report. The
 * candidate route reads the review too (`markCandidate`).
 */
function reviewShared(row: InboxRow, members: Set<string>): boolean {
  return (
    row.contextAccess &&
    row.userId !== null &&
    row.workspaceId !== null &&
    row.assessment !== null &&
    hasReport(row.assessment) &&
    members.has(`${row.workspaceId}:${row.userId}`)
  );
}

function toAdminView(row: InboxRow, { workspaces, members }: Beside): AdminFeedbackReport {
  const section = reportSectionSchema.safeParse(row.section);
  const workspaceName = row.workspaceId === null ? undefined : workspaces.get(row.workspaceId);
  const shared = reviewShared(row, members);
  return {
    id: row.id,
    kind: KIND_FROM_DB[row.kind],
    message: row.message,
    summary: row.summary,
    target: {
      review: row.assessment
        ? {
            state: 'present',
            frameworkVersion: {
              id: row.assessment.frameworkVersion.id,
              label: versionLabel(row.assessment.frameworkVersion),
            },
          }
        : namedAReview(row)
          ? { state: 'unavailable' }
          : { state: 'none' },
      section: section.success ? section.data : null,
      item: row.item,
      rewrite: row.kind === 'REWRITE' ? (row.rewriteId ? 'present' : 'unavailable') : null,
      workspace:
        row.workspaceId !== null && workspaceName !== undefined
          ? { id: row.workspaceId, name: workspaceName }
          : null,
    },
    // As the writer sees it: a grant whose review is gone reads as off.
    contextAccess: row.contextAccess && hasSomethingToShare(row),
    conversationId: row.conversationId,
    status: STATUS_FROM_DB[row.status],
    statusNote: row.statusNote,
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    canMarkCandidate: shared,
    calibration:
      row.calibrationCandidate && row.calibrationMarkedAt !== null
        ? {
            note: row.calibrationNote ?? '',
            markedAt: row.calibrationMarkedAt.toISOString(),
            stillShared: shared,
          }
        : null,
    createdAt: row.createdAt.toISOString(),
    version: inboxVersion(row),
  };
}

/** What the team writes on a report, and so what its version covers. */
type TeamWritten = Pick<
  FeedbackReport,
  'status' | 'statusNote' | 'calibrationCandidate' | 'calibrationNote'
>;

/**
 * The version of what the team writes on a report: its status and note, and
 * its calibration mark and note (`lib/api/record-version.ts`). Erasure
 * scrubbing either note changes it, so a save from a page loaded before the
 * scrub is refused rather than putting the writer's name back.
 */
export function inboxVersion(row: TeamWritten): string {
  return recordVersion([
    'feedback-status',
    row.status,
    row.statusNote,
    row.calibrationCandidate,
    row.calibrationNote,
  ]);
}

/**
 * The names of the workspaces `rows` were sent from, and which writers are
 * still members of theirs. Call inside the system scope.
 */
async function readBeside(rows: readonly FeedbackReport[]): Promise<Beside> {
  const ids = [
    ...new Set(rows.map((row) => row.workspaceId).filter((id): id is string => id !== null)),
  ];
  // Only a grant can make a review shared, so only those writers are looked up.
  const pairs = rows.flatMap((row) =>
    row.contextAccess && row.userId !== null && row.workspaceId !== null
      ? [{ orgId: row.workspaceId, userId: row.userId }]
      : []
  );
  const [orgs, memberships] = await Promise.all([
    ids.length === 0
      ? []
      : prisma.org.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    pairs.length === 0
      ? []
      : prisma.orgMembership.findMany({
          where: { OR: pairs },
          select: { orgId: true, userId: true },
        }),
  ]);
  return {
    workspaces: new Map(orgs.map((org) => [org.id, org.name])),
    members: new Set(memberships.map((m) => `${m.orgId}:${m.userId}`)),
  };
}

/** One report as the inbox shows it. Call inside the system scope. */
async function readView(reportId: string): Promise<AdminFeedbackReport> {
  const row = await prisma.feedbackReport.findUnique({
    where: { id: reportId },
    include: WITH_FRAMEWORK_VERSION,
  });
  if (!row) throw new NotFoundError('Feedback not found');
  return toAdminView(row, await readBeside([row]));
}

/** One report as the inbox shows it, for `GET /api/v1/admin/feedback/{id}`. */
export async function getInboxReport(reportId: string): Promise<AdminFeedbackReport> {
  return runAsSystem('app.feedback: admin report', () => readView(reportId));
}

/**
 * Lock the report, check `loadedAt` against its version, and write what
 * `write` answers, in one transaction. The inbox's status change, the
 * candidate mark and erasure's scrub (`scrubFeedbackOf`) all take this row
 * lock before reading, so each is ordered against the others: a page loaded
 * before one of them is refused (412), and none writes over a save made after
 * it read. Answers the report as the inbox now shows it. Call inside the
 * system scope.
 */
async function lockedSave(
  reportId: string,
  loadedAt: readonly string[],
  write: (
    current: FeedbackReport,
    tx: Prisma.TransactionClient
  ) => Prisma.FeedbackReportUpdateInput | Promise<Prisma.FeedbackReportUpdateInput>
): Promise<AdminFeedbackReport> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM app_feedback_report WHERE id = ${reportId} FOR NO KEY UPDATE`;
    const current = await tx.feedbackReport.findUnique({ where: { id: reportId } });
    if (!current) throw new NotFoundError('Feedback not found');
    assertCurrentVersion(loadedAt, inboxVersion(current));
    const data = await write(current, tx);
    await tx.feedbackReport.update({ where: { id: reportId }, data });
  });
  // Deleted since the write committed: not found.
  return readView(reportId);
}

/** The first moment after UTC day `day` (`YYYY-MM-DD`). */
function dayAfter(day: string): Date {
  const next = new Date(`${day}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** The inbox's filters as a query. Exported for its test. */
export function inboxWhere(query: AdminFeedbackQuery): Prisma.FeedbackReportWhereInput {
  const where: Prisma.FeedbackReportWhereInput = {};
  if (query.kind) where.kind = KIND_TO_DB[query.kind];
  if (query.status) where.status = STATUS_TO_DB[query.status];
  if (query.section) where.section = query.section;
  if (query.frameworkVersionId) {
    where.assessment = { frameworkVersionId: query.frameworkVersionId };
  }
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
      ...(query.to ? { lt: dayAfter(query.to) } : {}),
    };
  }
  if (query.candidate === 'yes') where.calibrationCandidate = true;
  if (query.q) {
    const term = likeLiteral(query.q);
    where.OR = [
      { message: { contains: term, mode: 'insensitive' } },
      { summary: { contains: term, mode: 'insensitive' } },
    ];
  }
  return where;
}

/**
 * Every writer's reports, newest first, narrowed by `query`. At most
 * {@link ADMIN_FEEDBACK_LIST_LIMIT}; `truncated` says more matched. Answers
 * every framework version too, for the filter.
 */
export async function listInbox(query: AdminFeedbackQuery): Promise<AdminFeedbackList> {
  return runAsSystem('app.feedback: admin inbox', async () => {
    const [rows, versions] = await Promise.all([
      prisma.feedbackReport.findMany({
        where: inboxWhere(query),
        include: WITH_FRAMEWORK_VERSION,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: ADMIN_FEEDBACK_LIST_LIMIT + 1,
      }),
      prisma.frameworkVersion.findMany({
        select: { id: true, version: true, framework: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    ]);
    const listed = rows.slice(0, ADMIN_FEEDBACK_LIST_LIMIT);
    const beside = await readBeside(listed);
    return {
      reports: listed.map((row) => toAdminView(row, beside)),
      truncated: rows.length > ADMIN_FEEDBACK_LIST_LIMIT,
      frameworkVersions: versions.map((v) => ({ id: v.id, label: versionLabel(v) })),
    };
  });
}

/**
 * Move a report to `status`, with the team's note. A `note` given replaces
 * the note (an empty one or `null` clears it); one left out keeps it.
 * `statusChangedAt` moves only when the status does, so changing the note
 * alone keeps the date. Any status may follow any other: a report triaged by
 * mistake goes back to `new`.
 *
 * **Refused once the report has moved on** (412, `lib/api/record-version.ts`):
 * `loadedAt` is the `If-Match` the save was sent with ({@link lockedSave}).
 */
export async function setInboxStatus(
  reportId: string,
  { status, note }: UpdateFeedbackStatusBody,
  loadedAt: readonly string[]
): Promise<AdminFeedbackReport> {
  return runAsSystem('app.feedback: admin status', () =>
    lockedSave(reportId, loadedAt, (current) => {
      const next = STATUS_TO_DB[status];
      return {
        status: next,
        ...(next !== current.status ? { statusChangedAt: new Date() } : {}),
        ...(note !== undefined ? { statusNote: note } : {}),
      };
    })
  );
}

/** 409: the team cannot see the review, so it may not be marked. */
export class ReviewNotSharedError extends APIError {
  constructor() {
    super(
      'This report can be marked as a calibration candidate only while the writer lets the team see its review, and the review is still there.',
      'REVIEW_NOT_SHARED',
      409
    );
    this.name = 'ReviewNotSharedError';
  }
}

/**
 * Mark a report as a calibration candidate, with the team's note on what the
 * judges should have said, or change the note on one already marked (its
 * date is kept). Only while the team can see its review: the writer's
 * agreement stands, they are still in the workspace, and the review is there
 * with its report (`reportContext`, the rule the team's view applies). 409
 * `REVIEW_NOT_SHARED` otherwise, writing nothing.
 *
 * The review is read to check it, never stored: only the mark, the note and
 * the date are written.
 *
 * **Checked again under the row lock**, from the report's own row and the
 * writer's membership: the grant still stands, the writer is not erased, the
 * review is still named (deleting it nulls `assessmentId`) and the writer is
 * still in its workspace. A withdrawal, erasure or deletion that lands
 * between the first check and the lock is refused, not written over. The
 * membership row is not locked, so a writer who leaves after this read is
 * not caught here; the inbox then shows the mark as no longer shared, since
 * `stillShared` is read live each time.
 */
export async function markCandidate(
  reportId: string,
  { note }: MarkCandidateBody,
  loadedAt: readonly string[]
): Promise<AdminFeedbackReport> {
  const seen = await reportContext(reportId, { requireGrant: true });
  if (seen.state !== 'shown' || seen.context.review.state !== 'shown') {
    throw new ReviewNotSharedError();
  }
  return runAsSystem('app.feedback: mark calibration candidate', () =>
    lockedSave(reportId, loadedAt, async (current, tx) => {
      const { userId, workspaceId } = current;
      if (
        !current.contextAccess ||
        userId === null ||
        workspaceId === null ||
        current.assessmentId === null
      ) {
        throw new ReviewNotSharedError();
      }
      const member = await tx.orgMembership.findUnique({
        where: { orgId_userId: { orgId: workspaceId, userId } },
        select: { id: true },
      });
      if (!member) throw new ReviewNotSharedError();
      return {
        calibrationCandidate: true,
        calibrationNote: note,
        ...(current.calibrationCandidate && current.calibrationMarkedAt !== null
          ? {}
          : { calibrationMarkedAt: new Date() }),
      };
    })
  );
}

/**
 * Take a report off the calibration candidates, with its note. Always
 * allowed, shared or not, so a mark on a review the writer withdrew can be
 * cleared. A report not marked is answered as it is.
 */
export async function unmarkCandidate(
  reportId: string,
  loadedAt: readonly string[]
): Promise<AdminFeedbackReport> {
  return runAsSystem('app.feedback: unmark calibration candidate', () =>
    lockedSave(reportId, loadedAt, () => ({
      calibrationCandidate: false,
      calibrationNote: null,
      calibrationMarkedAt: null,
    }))
  );
}
