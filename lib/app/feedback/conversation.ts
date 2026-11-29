/**
 * The feedback conversation (t-116, `.context/app/feedback.md`): a writer
 * talks a note through with the feedback listener, which proposes a summary,
 * and a report is stored only when the writer confirms it.
 *
 * **Held by the platform.** The listener is the install org's
 * (`lib/app/feedback/listener.ts`), so the conversation, its messages and its
 * cost rows are the install org's: every read here runs inside
 * {@link asPlatform}, never in the writer's workspace. Nothing a request
 * carries picks the org, the agent or what the note is about once the
 * conversation has started: those are fixed here, and read back from the
 * conversation's own row.
 *
 * **What the note is about** is the conversation's `contextId`: the report's
 * fields bar the note itself ({@link encodeAbout}), validated when the
 * conversation starts. The note is the conversation's first message, the
 * writer's own. So confirming takes only the summary and the team's access
 * (`contextAccess`, t-118), and
 * the report is built from what the conversation holds.
 */
import { prisma } from '@/lib/db/client';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';
import { runAsOrg } from '@/lib/tenancy/context';
import { AccountBeingDeletedError } from '@/lib/app/feedback/reports';
import { FEEDBACK_DRAFT_CONTEXT, FEEDBACK_LISTENER_SLUG } from '@/lib/app/feedback/listener';
import {
  FEEDBACK_TURN_CAP,
  feedbackAboutSchema,
  type CreateFeedbackBody,
  type FeedbackAboutWire,
  type FeedbackKindWire,
} from '@/lib/app/feedback/wire';

/** Each kind, as the listener is told it. */
const KIND_FOR_LISTENER: Readonly<Record<FeedbackKindWire, string>> = {
  review: 'the review doesn’t land with them',
  rewrite: 'a rewrite got it wrong',
  request: 'something they want the app to do',
  bug: 'something that is broken',
  praise: 'something they like',
  other: 'something else',
};

/**
 * Run `fn` as the install org, where the listener and its conversations are.
 * `public-form` is the source for an org the route decides rather than one
 * the caller chose or belongs to; the writer has no role there.
 */
export function asPlatform<T>(fn: () => Promise<T>): Promise<T> {
  return runAsOrg(INSTALL_ORG_ID, fn, { source: 'public-form', role: null });
}

/** What the note is about, as the conversation's `contextId`: its fields in a fixed order. */
export function encodeAbout(draft: CreateFeedbackBody): string {
  const about: FeedbackAboutWire = {
    kind: draft.kind,
    ...(draft.assessmentId ? { assessmentId: draft.assessmentId } : {}),
    ...(draft.rewriteId ? { rewriteId: draft.rewriteId } : {}),
    ...(draft.section ? { section: draft.section } : {}),
    ...(draft.item ? { item: draft.item } : {}),
  };
  return JSON.stringify(about);
}

/** The `contextId` read back, or `null` for one that is not a draft's. */
export function decodeAbout(contextId: string | null): FeedbackAboutWire | null {
  if (!contextId) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(contextId);
  } catch {
    return null;
  }
  const about = feedbackAboutSchema.safeParse(raw);
  return about.success ? about.data : null;
}

/**
 * The listener's context block: what kind of note it is and which part of a
 * review it is about. Never the review's content, scores or the framework:
 * the listener asks what the writer expected, and needs none of it.
 */
export function describeAbout(about: FeedbackAboutWire | null): string {
  if (!about) return 'The writer’s note is about the app in general.';
  const lines = [`What the note is: ${KIND_FOR_LISTENER[about.kind]}.`];
  if (about.assessmentId) {
    lines.push(
      about.rewriteId
        ? 'It is about one of the writer’s reviews, and a rewrite of their writing made from it.'
        : 'It is about one of the writer’s reviews.'
    );
  }
  if (about.section) {
    lines.push(
      `The part of the review it was sent from: the ${about.section} section${about.item ? `, item ${about.item}` : ''}.`
    );
  }
  return lines.join('\n');
}

/** The context loader for {@link FEEDBACK_DRAFT_CONTEXT}, registered in `lib/app/context-contributors.ts`. */
export function feedbackDraftContext(contextId: string): Promise<string> {
  return Promise.resolve(describeAbout(decodeAbout(contextId)));
}

/**
 * The listener's row in the install org, or `null` while it is not
 * reconciled. A turn needs it active (`switchedOffToo: false`); confirming a
 * summary it already proposed does not, so a listener switched off meanwhile
 * does not lose the writer's summary.
 */
export function findListener(
  { switchedOffToo }: { switchedOffToo: boolean } = { switchedOffToo: false }
): Promise<{ id: string; rateLimitRpm: number | null } | null> {
  return prisma.aiAgent.findFirst({
    where: {
      slug: FEEDBACK_LISTENER_SLUG,
      isSystem: true,
      ...(switchedOffToo ? {} : { isActive: true }),
    },
    select: { id: true, rateLimitRpm: true },
  });
}

/**
 * Archive the writer's listener conversations that are still open: all of
 * them when a new one starts (no `only`), or just `only` once its report is
 * stored. Call inside {@link asPlatform}.
 *
 * The listener is `internal`, so a writer can never archive a conversation
 * themselves, and the chat handler counts their active ones against the
 * install org's `maxConversationsPerUser`. Without this, a writer who had
 * talked enough notes through would be refused every new conversation for
 * good. A writer has one conversation open at a time; one in a second tab is
 * archived when the next starts, and can then still be confirmed, not
 * continued. An archived conversation is kept, not deleted.
 */
export async function archiveListenerConversations(
  userId: string,
  listenerId: string,
  only?: string
): Promise<void> {
  await prisma.aiConversation.updateMany({
    where: {
      userId,
      agentId: listenerId,
      contextType: FEEDBACK_DRAFT_CONTEXT,
      isActive: true,
      ...(only ? { id: only } : {}),
    },
    data: { isActive: false },
  });
}

/** One of the writer's conversations with the listener, as the routes need it. */
export interface ListenerConversation {
  id: string;
  about: FeedbackAboutWire;
  /** The `contextId` it was started with, to pass on unchanged. */
  contextId: string;
  /** How many turns the writer has taken, the note included. */
  writerTurns: number;
}

/**
 * The writer's conversation with the listener, or `null` when there is no
 * such conversation of theirs: another writer's, another agent's, or one
 * whose context is not a draft's all read as not found, and an archived one
 * too unless `archivedToo` (confirming reads one; a turn never does). Call
 * inside {@link asPlatform}.
 */
export async function findListenerConversation(
  userId: string,
  listenerId: string,
  conversationId: string,
  { archivedToo }: { archivedToo: boolean } = { archivedToo: false }
): Promise<ListenerConversation | null> {
  const row = await prisma.aiConversation.findFirst({
    where: {
      id: conversationId,
      userId,
      agentId: listenerId,
      ...(archivedToo ? {} : { isActive: true }),
      contextType: FEEDBACK_DRAFT_CONTEXT,
    },
    select: {
      id: true,
      contextId: true,
      _count: { select: { messages: { where: { role: 'user' } } } },
    },
  });
  const about = decodeAbout(row?.contextId ?? null);
  if (!row?.contextId || !about) return null;
  return { id: row.id, about, contextId: row.contextId, writerTurns: row._count.messages };
}

/**
 * Whether a report already came out of this conversation. Its conversation
 * is archived once it does, so a turn never finds it; this holds the line
 * too when that archive failed.
 */
export async function hasReport(conversationId: string): Promise<boolean> {
  const report = await prisma.feedbackReport.findFirst({
    where: { conversationId },
    select: { id: true },
  });
  return report !== null;
}

/**
 * Refuse a writer whose erasure has been asked for (403
 * `ACCOUNT_BEING_DELETED`), as sending a report does: a turn would write
 * conversation, message and cost rows for the erasure to chase.
 */
export async function assertNotBeingErased(userId: string): Promise<void> {
  const writer = await prisma.user.findUnique({
    where: { id: userId },
    select: { erasureRequestedAt: true },
  });
  if (!writer || writer.erasureRequestedAt) throw new AccountBeingDeletedError();
}

/** Whether the writer may take another turn. */
export function turnsLeft(conversation: ListenerConversation): boolean {
  return conversation.writerTurns < FEEDBACK_TURN_CAP;
}

/**
 * The writer's note, the conversation's first message of theirs. `null` if
 * it is gone (it never is while the conversation is: they go together).
 * Call inside {@link asPlatform}.
 */
export async function readNote(userId: string, conversationId: string): Promise<string | null> {
  const first = await prisma.aiMessage.findFirst({
    where: { conversationId, role: 'user', conversation: { userId } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { content: true },
  });
  return first?.content ?? null;
}
