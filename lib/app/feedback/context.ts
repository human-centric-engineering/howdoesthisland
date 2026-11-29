/**
 * What a feedback report is about, as the HowDoesThisLand team would see it
 * (t-118, `.context/app/feedback.md`; owner ruling, 2026-11-29): the review
 * with its copy, the rewrite, and the feedback conversation.
 *
 * **One builder for the writer and the admin.** {@link buildContext} is what
 * the admin's view reads (`GET /api/v1/admin/feedback/{id}/context`) and what
 * the writer's two previews read (`GET /api/v1/feedback/preview` before
 * sending, `GET /api/v1/feedback/{id}/context` after), so what a writer is
 * shown before agreeing is what the team then sees.
 *
 * **The writer's agreement is the only way in.** {@link reportContext} shows
 * a report's context only while `contextAccess` is on, the writer has not
 * been erased, and they are still a member of the workspace it was sent from
 * (leaving counts as withdrawing). Support access is not a way round it.
 *
 * **Read live, never copied.** Each read goes to the review, rewrite and
 * conversation as they are now, so withdrawing, a deletion and the
 * workspace's retention apply at once.
 *
 * **Where each part is read.** The review and rewrite are the workspace's:
 * read inside it (`runAsOrg`), through the same reader the review's API
 * route uses, and only by id within that workspace. The conversation is the
 * platform's, kept in the install org (t-116), and only the writer's own:
 * read there, by its id and the writer's id.
 */
import type { FeedbackReport } from '@prisma/client';
import { NotFoundError, ValidationError } from '@/lib/api/errors';
import { prisma } from '@/lib/db/client';
import { requireOrgId, runAsOrg, runAsSystem } from '@/lib/tenancy/context';
import { readAssessment } from '@/lib/app/assessments/api/views';
import {
  asPlatform,
  findListener,
  findListenerConversation,
} from '@/lib/app/feedback/conversation';
import { assertTargetInWorkspace, KIND_FROM_DB } from '@/lib/app/feedback/reports';
import { asOnTheWire } from '@/lib/app/reports/pdf/print-source';
import { shareableAssessment } from '@/lib/app/reports/share/service';
import {
  reportSectionSchema,
  type AdminFeedbackContext,
  type ContextTurn,
  type FeedbackContextWire,
  type FeedbackKindWire,
  type FeedbackPreviewQuery,
  type ReportSectionId,
} from '@/lib/app/feedback/wire';

/** What a context is built from: what the report is about, and where. */
export interface ContextSource {
  /** Who sent it: the conversation is read only as theirs. */
  userId: string;
  /** The workspace its review and rewrite are in, or `null` once it is deleted. */
  workspaceId: string | null;
  kind: FeedbackKindWire;
  /** The review it is about: `null` when it named none, or the review is gone. */
  assessmentId: string | null;
  /** Whether it named a review when it was sent, so a gone one reads as unavailable. */
  namedReview: boolean;
  rewriteId: string | null;
  section: ReportSectionId | null;
  item: string | null;
  conversationId: string | null;
}

/**
 * The review, its rewrite and the conversation, read live. A part named and
 * not found (deleted, purged, or outside the workspace) is `unavailable`;
 * a part never named is `none`.
 */
export async function buildContext(source: ContextSource): Promise<FeedbackContextWire> {
  const [review, rewrite, conversation] = await Promise.all([
    readReview(source),
    readRewrite(source),
    readConversation(source),
  ]);
  return {
    about: { kind: source.kind, section: source.section, item: source.item },
    review,
    rewrite,
    conversation,
  };
}

/** Whether a context has anything in it to show. */
export function hasAnythingShown(context: FeedbackContextWire): boolean {
  return (
    context.review.state === 'shown' ||
    context.review.state === 'not_ready' ||
    context.rewrite.state === 'shown' ||
    context.conversation.state === 'shown'
  );
}

/** Run `fn` inside the review's workspace, as a reader with no role there. */
function inWorkspace<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
  return runAsOrg(workspaceId, fn, { role: null });
}

async function readReview(source: ContextSource): Promise<FeedbackContextWire['review']> {
  if (source.assessmentId === null || source.workspaceId === null) {
    return source.namedReview || source.assessmentId !== null
      ? { state: 'unavailable' }
      : { state: 'none' };
  }
  const { assessmentId } = source;
  const found = await inWorkspace(source.workspaceId, () => readAssessment(assessmentId));
  if (!found) return { state: 'unavailable' };
  // What a share link serves of it, and nothing more: the report's fields and
  // the copy, none of the workspace's. The model is never sent (IP, t-67):
  // the page that draws it reads the model in process.
  const shared = shareableAssessment(found);
  return shared === null
    ? { state: 'not_ready' }
    : { state: 'shown', assessment: asOnTheWire(shared) };
}

async function readRewrite(source: ContextSource): Promise<FeedbackContextWire['rewrite']> {
  if (source.kind !== 'rewrite') return { state: 'none' };
  if (source.rewriteId === null || source.assessmentId === null || source.workspaceId === null) {
    return { state: 'unavailable' };
  }
  const { rewriteId, assessmentId, workspaceId } = source;
  const row = await inWorkspace(workspaceId, () =>
    prisma.rewrite.findFirst({
      where: { id: rewriteId, assessmentId, orgId: workspaceId },
      select: { focus: true, draft: true },
    })
  );
  return row ? { state: 'shown', focus: row.focus, draft: row.draft } : { state: 'unavailable' };
}

async function readConversation(
  source: ContextSource
): Promise<FeedbackContextWire['conversation']> {
  if (source.conversationId === null) return { state: 'none' };
  const { conversationId, userId } = source;
  const messages = await asPlatform(() =>
    prisma.aiMessage.findMany({
      // The writer's own conversation, by its id and theirs.
      where: { conversationId, conversation: { userId }, role: { in: ['user', 'assistant'] } },
      select: { role: true, content: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
  );
  // What was said, never a tool call: an assistant message that only called
  // the summary tool has no words of its own.
  const turns: ContextTurn[] = messages
    .filter((m) => m.content.trim() !== '')
    .map((m) => ({
      from: m.role === 'user' ? 'writer' : 'listener',
      text: m.content,
      at: m.createdAt.toISOString(),
    }));
  return turns.length > 0 ? { state: 'shown', turns } : { state: 'unavailable' };
}

/** A stored report as a context's source. Its writer must be known. */
export function sourceOf(row: FeedbackReport & { userId: string }): ContextSource {
  const section = reportSectionSchema.safeParse(row.section);
  return {
    userId: row.userId,
    workspaceId: row.workspaceId,
    kind: KIND_FROM_DB[row.kind],
    assessmentId: row.assessmentId,
    namedReview: row.namedReview,
    rewriteId: row.rewriteId,
    section: section.success ? section.data : null,
    item: row.item,
    conversationId: row.conversationId,
  };
}

/**
 * What one report is about, as the team would see it, or why they cannot.
 *
 * With `requireGrant` (the admin's read), it is shown only while the writer's
 * agreement stands. Without it (the writer's own preview of a report they
 * sent), it is shown whether or not they have agreed yet, so they can look
 * first; every other rule is the same, so the preview never shows what the
 * team could not see.
 *
 * Read as the system: the report has no `orgId`, and whether the writer is
 * still a member is a row of the workspace's. `forUserId`, when given,
 * narrows to the writer's own report: another writer's reads as not found.
 */
export async function reportContext(
  reportId: string,
  { requireGrant, forUserId }: { requireGrant: boolean; forUserId?: string }
): Promise<AdminFeedbackContext> {
  const row = await runAsSystem('app.feedback: report context', () =>
    prisma.feedbackReport.findFirst({
      where: { id: reportId, ...(forUserId !== undefined ? { userId: forUserId } : {}) },
    })
  );
  if (!row) throw new NotFoundError('Feedback not found');
  if (row.userId === null) return { state: 'refused', reason: 'writer_erased' };
  if (requireGrant && !row.contextAccess) {
    return {
      state: 'refused',
      reason: row.contextAccessChangedAt === null ? 'not_granted' : 'withdrawn',
    };
  }
  // Leaving the workspace counts as withdrawing the workspace's review (owner
  // ruling, 2026-11-29): a grant to see it holds only while its writer is
  // still in it. The conversation is the writer's own, so their membership
  // does not decide it, as it does not decide a grant on it
  // (`setContextAccess`): once they have left, the review and rewrite read as
  // unavailable, and the conversation is still shown.
  let left = false;
  if (row.workspaceId !== null && row.assessmentId !== null) {
    const { workspaceId, userId } = row;
    const member = await runAsSystem('app.feedback: writer membership', () =>
      prisma.orgMembership.findUnique({
        where: { orgId_userId: { orgId: workspaceId, userId } },
        select: { id: true },
      })
    );
    left = member === null;
  }
  const source = sourceOf({ ...row, userId: row.userId });
  // No workspace to read in: the review and rewrite read as unavailable.
  const context = await buildContext(left ? { ...source, workspaceId: null } : source);
  if (!hasAnythingShown(context)) {
    return { state: 'refused', reason: left ? 'writer_left' : 'nothing_left' };
  }
  return { state: 'shown', context };
}

/**
 * What the team would see of a report `userId` has not sent yet, so they can
 * look before agreeing: a note about to be sent as written, or the note
 * being talked through in their feedback conversation, which already holds
 * what it is about. Read as the report would be stored: a review it names
 * must be in the workspace the writer is acting in (404 otherwise), and the
 * conversation must be theirs, with the listener.
 */
export async function previewContext(
  userId: string,
  query: FeedbackPreviewQuery
): Promise<AdminFeedbackContext> {
  const workspaceId = requireOrgId();
  let about: Omit<ContextSource, 'userId' | 'workspaceId' | 'namedReview' | 'conversationId'>;
  let conversationId: string | null = null;
  if (query.conversationId !== undefined) {
    const { conversationId: asked } = query;
    const held = await asPlatform(async () => {
      const listener = await findListener({ switchedOffToo: true });
      if (!listener) return null;
      return findListenerConversation(userId, listener.id, asked, {
        archivedToo: true,
      });
    });
    if (!held) throw new NotFoundError('Conversation not found');
    conversationId = held.id;
    about = aboutOf(held.about);
  } else if (query.kind !== undefined) {
    about = aboutOf({ ...query, kind: query.kind });
  } else {
    // The schema refuses this; held here too, so nothing is guessed.
    throw new ValidationError('Say what kind of note it is', { kind: ['Required'] });
  }
  if (about.assessmentId !== null) {
    await assertTargetInWorkspace(workspaceId, about.assessmentId, about.rewriteId ?? undefined);
  }
  const context = await buildContext({
    ...about,
    userId,
    workspaceId,
    namedReview: about.assessmentId !== null,
    conversationId,
  });
  return hasAnythingShown(context)
    ? { state: 'shown', context }
    : { state: 'refused', reason: 'nothing_left' };
}

function aboutOf(about: {
  kind: FeedbackKindWire;
  assessmentId?: string;
  rewriteId?: string;
  section?: ReportSectionId;
  item?: string;
}): Omit<ContextSource, 'userId' | 'workspaceId' | 'namedReview' | 'conversationId'> {
  return {
    kind: about.kind,
    assessmentId: about.assessmentId ?? null,
    // Only a `rewrite` report names a rewrite (`createFeedbackSchema`).
    rewriteId: about.kind === 'rewrite' ? (about.rewriteId ?? null) : null,
    section: about.section ?? null,
    item: about.item ?? null,
  };
}
