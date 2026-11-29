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
 */
import type { FeedbackReport, Prisma } from '@prisma/client';
import { NotFoundError } from '@/lib/api/errors';
import { assertCurrentVersion, recordVersion } from '@/lib/api/record-version';
import { prisma } from '@/lib/db/client';
import { runAsSystem } from '@/lib/tenancy/context';
import { likeLiteral } from '@/lib/app/credits/admin';
import { KIND_FROM_DB, KIND_TO_DB, STATUS_FROM_DB, STATUS_TO_DB } from '@/lib/app/feedback/reports';
import {
  ADMIN_FEEDBACK_LIST_LIMIT,
  reportSectionSchema,
  type AdminFeedbackList,
  type AdminFeedbackQuery,
  type AdminFeedbackReport,
  type UpdateFeedbackStatusBody,
} from '@/lib/app/feedback/wire';

/** What the inbox reads of a report's review: its framework version, and nothing else. */
const WITH_FRAMEWORK_VERSION = {
  assessment: {
    select: {
      frameworkVersion: {
        select: { id: true, version: true, framework: { select: { name: true } } },
      },
    },
  },
} satisfies Prisma.FeedbackReportInclude;

type InboxRow = FeedbackReport & {
  assessment: {
    frameworkVersion: { id: string; version: string; framework: { name: string } };
  } | null;
};

/** A framework version as the inbox names it: `Persuasion 0.6.0`. */
function versionLabel(version: { version: string; framework: { name: string } }): string {
  return `${version.framework.name} ${version.version}`;
}

/**
 * Whether a report named a review when it was sent. Once the review is
 * deleted or purged `assessmentId` is null, so this reads what only a report
 * about a review carries: a `review` or `rewrite` kind, a section or item, or
 * a review-access setting. A request or praise sent from a review, with none
 * of those, reads as about no review once the review is gone.
 */
function namedAReview(row: FeedbackReport): boolean {
  return (
    row.assessmentId !== null ||
    row.kind === 'REVIEW' ||
    row.kind === 'REWRITE' ||
    row.section !== null ||
    row.item !== null ||
    row.reviewAccessChangedAt !== null
  );
}

function toAdminView(row: InboxRow, workspaces: Map<string, string>): AdminFeedbackReport {
  const section = reportSectionSchema.safeParse(row.section);
  const workspaceName = row.workspaceId === null ? undefined : workspaces.get(row.workspaceId);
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
    reviewAccess: row.reviewAccess && row.assessmentId !== null,
    conversationId: row.conversationId,
    status: STATUS_FROM_DB[row.status],
    statusNote: row.statusNote,
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    version: inboxVersion(row),
  };
}

/**
 * The version of what a status change writes: the status and the team's note
 * (`lib/api/record-version.ts`). Erasure scrubbing the note changes it, so a
 * save from a page loaded before the scrub is refused rather than putting the
 * writer's name back.
 */
export function inboxVersion(row: Pick<FeedbackReport, 'status' | 'statusNote'>): string {
  return recordVersion(['feedback-status', row.status, row.statusNote]);
}

/** The names of the workspaces `rows` were sent from. Call inside the system scope. */
async function workspaceNames(rows: readonly FeedbackReport[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(rows.map((row) => row.workspaceId).filter((id): id is string => id !== null)),
  ];
  if (ids.length === 0) return new Map();
  const orgs = await prisma.org.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(orgs.map((org) => [org.id, org.name]));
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
    const workspaces = await workspaceNames(listed);
    return {
      reports: listed.map((row) => toAdminView(row, workspaces)),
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
 * `loadedAt` is the `If-Match` the save was sent with. The row is locked and
 * its version checked in the transaction that writes. Another admin's save
 * takes the same lock, and so does erasure's scrub, before it reads the note
 * (`scrubFeedbackOf`), so each is ordered against this one: a page loaded
 * before either is refused, and neither writes over a save made after it read.
 */
export async function setInboxStatus(
  reportId: string,
  { status, note }: UpdateFeedbackStatusBody,
  loadedAt: readonly string[]
): Promise<AdminFeedbackReport> {
  return runAsSystem('app.feedback: admin status', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM app_feedback_report WHERE id = ${reportId} FOR NO KEY UPDATE`;
      const current = await tx.feedbackReport.findUnique({
        where: { id: reportId },
        select: { status: true, statusNote: true },
      });
      if (!current) throw new NotFoundError('Feedback not found');
      assertCurrentVersion(loadedAt, inboxVersion(current));
      const next = STATUS_TO_DB[status];
      await tx.feedbackReport.update({
        where: { id: reportId },
        data: {
          status: next,
          ...(next !== current.status ? { statusChangedAt: new Date() } : {}),
          ...(note !== undefined ? { statusNote: note } : {}),
        },
      });
    });
    const row = await prisma.feedbackReport.findUnique({
      where: { id: reportId },
      include: WITH_FRAMEWORK_VERSION,
    });
    // Deleted since the write committed.
    if (!row) throw new NotFoundError('Feedback not found');
    return toAdminView(row, await workspaceNames([row]));
  });
}
