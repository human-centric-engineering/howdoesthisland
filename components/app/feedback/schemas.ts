/**
 * What the feedback components share (t-115, `.context/app/feedback.md`):
 * the routes, the pages, and the words for each kind of report.
 */
import { z } from 'zod';
import {
  FEEDBACK_PREVIEW_PATH,
  feedbackReportSchema,
  type CreateFeedbackBody,
  type FeedbackKindWire,
  type ReportSectionId,
} from '@/lib/app/feedback/wire';

export const FEEDBACK_ENDPOINT = '/api/v1/feedback';

export const feedbackItemEndpoint = (id: string): string =>
  `${FEEDBACK_ENDPOINT}/${encodeURIComponent(id)}`;

/** Where a writer sends feedback not tied to a review: the app nav's Feedback entry. */
export const FEEDBACK_PAGE = '/feedback';

/** Where a writer sees what they sent: under account settings. */
export const YOUR_FEEDBACK_PAGE = '/settings/feedback';

/** Who reads feedback, said wherever it is sent from. */
export const FEEDBACK_READER_LINE = 'The HowDoesThisLand team reads every note.';

export const feedbackListSchema = z.array(feedbackReportSchema);

/** What a report is about, as the writer reads it in the dialog. */
export const KIND_LABEL: Readonly<Record<FeedbackKindWire, string>> = {
  review: 'This review doesn’t land with me',
  rewrite: 'This rewrite got it wrong',
  request: 'Something I’d like it to do',
  bug: 'Something broke',
  praise: 'Something that worked well',
  other: 'Something else',
};

/** The same, short, for the list of what a writer sent. */
export const KIND_SHORT: Readonly<Record<FeedbackKindWire, string>> = {
  review: 'Review',
  rewrite: 'Rewrite',
  request: 'Request',
  bug: 'Bug',
  praise: 'Praise',
  other: 'Other',
};

/**
 * What a report is about, when it is about a review: the review, and the part
 * of its report, by the report's ids (never a section's number). A `rewriteId`
 * names one of its rewrites.
 */
export interface FeedbackAbout {
  assessmentId: string;
  section?: ReportSectionId;
  item?: string;
  rewriteId?: string;
}

/**
 * The kinds a writer may pick, for what the report is about. A `review` or
 * `rewrite` report needs its review, and a `rewrite` one its rewrite
 * (`createFeedbackSchema`), so they are offered only where there is one.
 */
export function kindsFor(about: FeedbackAbout | null): FeedbackKindWire[] {
  const anywhere: FeedbackKindWire[] = ['request', 'bug', 'praise', 'other'];
  if (!about) return anywhere;
  return about.rewriteId ? ['rewrite', 'review', ...anywhere] : ['review', ...anywhere];
}

/** What the form asks: the kind, the note, and whether the team may see what it is about. */
export interface FeedbackDraft {
  kind: FeedbackKindWire;
  message: string;
  contextAccess: boolean;
}

/** What is sent, for what the report is about. Only a `rewrite` report names its rewrite. */
export function feedbackBody(
  draft: FeedbackDraft,
  about: FeedbackAbout | null
): CreateFeedbackBody {
  const body: CreateFeedbackBody = { kind: draft.kind, message: draft.message.trim() };
  if (!about) return body;
  return {
    ...body,
    assessmentId: about.assessmentId,
    ...(about.section ? { section: about.section } : {}),
    ...(about.item ? { item: about.item } : {}),
    ...(draft.kind === 'rewrite' && about.rewriteId ? { rewriteId: about.rewriteId } : {}),
    contextAccess: draft.contextAccess,
  };
}

/**
 * The agreement's label, for what there is to share (t-118): the review and
 * the copy behind it, the conversation, or both.
 */
export function contextAccessLabel({
  review,
  conversation,
}: {
  review: boolean;
  conversation: boolean;
}): string {
  if (review && conversation) return 'The team may see this review, my copy and our conversation';
  if (review) return 'The team may see this review and my copy';
  return 'The team may see our conversation';
}

/** What it opens, said under the agreement wherever it is offered. */
export const SHOW_WHAT_THEY_SEE = 'Show what they’d see';

/**
 * The preview of a note not sent yet: what it is about, or the conversation
 * it is being talked through in, which holds that already.
 */
export function previewHref(
  target: { conversationId: string } | { kind: FeedbackKindWire; about: FeedbackAbout | null }
): string {
  const query = new URLSearchParams();
  if ('conversationId' in target) {
    query.set('conversationId', target.conversationId);
  } else {
    query.set('kind', target.kind);
    const { about } = target;
    if (about) {
      query.set('assessmentId', about.assessmentId);
      if (about.section) query.set('section', about.section);
      if (about.item) query.set('item', about.item);
      if (target.kind === 'rewrite' && about.rewriteId) query.set('rewriteId', about.rewriteId);
    }
  }
  return `${FEEDBACK_PREVIEW_PATH}?${query.toString()}`;
}
