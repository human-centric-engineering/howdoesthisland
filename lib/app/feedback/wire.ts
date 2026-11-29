/**
 * Feedback reports on the wire (t-114, `.context/app/feedback.md`): what a
 * writer sends, and what they get back. Client-safe: the dialog (t-115)
 * parses with these too.
 */
import { z } from 'zod';

/**
 * The most reports a writer may list at once, newest first. Here, not with
 * the query, so Your feedback can say when it shows only these (t-115).
 */
export const MAX_LISTED_REPORTS = 200;

/** The longest a feedback message may be, in characters. */
export const MAX_FEEDBACK_MESSAGE = 4000;

/**
 * What a report says: `review`, the review doesn't land with them (its score,
 * a recommendation, a note); `rewrite`, a rewrite got it wrong; `request`,
 * something they want the product to do; `bug`; `praise`; `other`.
 */
export const FEEDBACK_KINDS = ['review', 'rewrite', 'request', 'bug', 'praise', 'other'] as const;

export const feedbackKindSchema = z.enum(FEEDBACK_KINDS);

export type FeedbackKindWire = z.infer<typeof feedbackKindSchema>;

/** Where a report is in the team's hands. The inbox moves it (t-117). */
export const FEEDBACK_STATUSES = ['new', 'triaged', 'actioned', 'wont_do'] as const;

export const feedbackStatusSchema = z.enum(FEEDBACK_STATUSES);

/**
 * The report's sections, by the ids `components/app/report/report.tsx`
 * gives them. A reaction is keyed on the id, never on the section's number,
 * which shifts when an empty section is left out.
 */
export const REPORT_SECTIONS = [
  'verdict',
  'lands',
  'copy',
  'recommendations',
  'flags',
  'dimensions',
  'duties',
  'perspectives',
  'craft',
  'culture',
  'context',
  'method',
] as const;

export const reportSectionSchema = z.enum(REPORT_SECTIONS);

export type ReportSectionId = z.infer<typeof reportSectionSchema>;

/**
 * An item within a section, by the report's own key: `rec-3`, `note-2`,
 * `ethos`, `dim-<id>`. Opaque here; lower-case letters, digits, hyphens and
 * underscores.
 */
export const reportItemSchema = z
  .string()
  // Underscores too: a dimension's key carries the framework's id (`dim-aud_hook`).
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'An item is a key such as rec-3 or ethos');

/**
 * The item key for a part of the report built from a framework's own id
 * (`dim-<id>`, an appeal's id), or `undefined` when that id does not fit the
 * item grammar. A framework's ids are free strings, so the report asks here
 * rather than build a key the route would refuse: the control then names the
 * section alone. Every shipped framework's ids are held to the grammar by a
 * test, so this is a backstop rather than the normal path.
 */
export function reportItemKey(key: string): string | undefined {
  return reportItemSchema.safeParse(key).success ? key : undefined;
}

const id = z.string().trim().min(1).max(64);

/**
 * `POST /api/v1/feedback`. A report about a review names it; one about a
 * rewrite names both, and the rewrite must be the review's (and only a
 * `rewrite` report names one). A section or an item, and review access, need a
 * review.
 */
export const createFeedbackSchema = z
  .object({
    kind: feedbackKindSchema,
    message: z.string().trim().min(1).max(MAX_FEEDBACK_MESSAGE),
    assessmentId: id.optional(),
    rewriteId: id.optional(),
    section: reportSectionSchema.optional(),
    item: reportItemSchema.optional(),
    /** Whether the team may look at the review. Off unless given. */
    reviewAccess: z.boolean().optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if ((body.kind === 'review' || body.kind === 'rewrite') && !body.assessmentId) {
      ctx.addIssue({
        code: 'custom',
        path: ['assessmentId'],
        message: `A ${body.kind} report names the review`,
      });
    }
    if (body.kind === 'rewrite' && !body.rewriteId) {
      ctx.addIssue({
        code: 'custom',
        path: ['rewriteId'],
        message: 'A rewrite report names the rewrite',
      });
    }
    if (body.kind !== 'rewrite' && body.rewriteId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['rewriteId'],
        message: 'Only a rewrite report names a rewrite',
      });
    }
    if (body.assessmentId) return;
    for (const field of ['rewriteId', 'section', 'item'] as const) {
      if (body[field] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [field], message: `${field} needs an assessmentId` });
      }
    }
    if (body.reviewAccess) {
      ctx.addIssue({
        code: 'custom',
        path: ['reviewAccess'],
        message: 'Review access needs an assessmentId',
      });
    }
  });

export type CreateFeedbackBody = z.infer<typeof createFeedbackSchema>;

/** `PATCH /api/v1/feedback/{id}`: grant or withdraw review access, and nothing else. */
export const updateFeedbackSchema = z.object({ reviewAccess: z.boolean() }).strict();

export type UpdateFeedbackBody = z.infer<typeof updateFeedbackSchema>;

export const feedbackParamSchema = z.object({ id });

/** One report, as its writer sees it. Times are ISO strings on the wire. */
export const feedbackReportSchema = z.object({
  id: z.string(),
  kind: feedbackKindSchema,
  message: z.string(),
  summary: z.string().nullable(),
  assessmentId: z.string().nullable(),
  rewriteId: z.string().nullable(),
  /**
   * The workspace it was sent from, where its review lives: the list of a
   * writer's reports spans every workspace, and a review opens only in its
   * own (t-115). `null` once that workspace is deleted.
   */
  workspaceId: z.string().nullable(),
  section: reportSectionSchema.nullable(),
  item: z.string().nullable(),
  reviewAccess: z.boolean(),
  reviewAccessChangedAt: z.iso.datetime().nullable(),
  status: feedbackStatusSchema,
  createdAt: z.iso.datetime(),
});

export type FeedbackReportWire = z.infer<typeof feedbackReportSchema>;

// ─── The feedback conversation (t-116) ──────────────────────────────────────

/** The feedback listener's one tool: hand the writer a summary to confirm. */
export const PROPOSE_SUMMARY_SLUG = 'propose_feedback_summary';

/**
 * The most turns a writer may take in one conversation, the note included.
 * Past it the dialog offers to send the note as written: a conversation that
 * has not reached a summary in eight turns will not, and each turn is the
 * platform's spend.
 */
export const FEEDBACK_TURN_CAP = 8;

/** The longest a confirmed summary may be, in characters. */
export const MAX_FEEDBACK_SUMMARY = 2000;

/** The longest one turn of the writer's in a feedback conversation may be. */
export const MAX_FEEDBACK_TURN = 2000;

/**
 * What a note is about, without the note: the fields of a report a
 * conversation fixes when it starts, held as its `contextId`. Read back by
 * the listener's context and when the summary is confirmed.
 */
export const feedbackAboutSchema = z
  .object({
    kind: feedbackKindSchema,
    assessmentId: id.optional(),
    rewriteId: id.optional(),
    section: reportSectionSchema.optional(),
    item: reportItemSchema.optional(),
  })
  .strict();

export type FeedbackAboutWire = z.infer<typeof feedbackAboutSchema>;

/**
 * One turn of a feedback conversation: the first carries the draft (its note
 * is the writer's opening message, and review access waits for the
 * confirmation), every later one the conversation and what the writer says.
 */
export const feedbackTurnSchema = z.union([
  z.object({ draft: createFeedbackSchema }).strict(),
  z
    .object({
      conversationId: id,
      message: z.string().trim().min(1).max(MAX_FEEDBACK_TURN),
    })
    .strict(),
]);

export type FeedbackTurnBody = z.infer<typeof feedbackTurnSchema>;

/** The writer confirms a summary, as proposed or as they edited it. */
export const confirmFeedbackSchema = z
  .object({
    summary: z.string().trim().min(1).max(MAX_FEEDBACK_SUMMARY),
    reviewAccess: z.boolean().optional(),
  })
  .strict();

export type ConfirmFeedbackBody = z.infer<typeof confirmFeedbackSchema>;

/** What the listener's `propose_feedback_summary` answers, as the stream carries it. */
export const proposedSummarySchema = z.object({
  success: z.literal(true),
  data: z.object({ summary: z.string().min(1).max(MAX_FEEDBACK_SUMMARY) }),
});

/**
 * The events a feedback conversation's stream carries, as the API documents
 * them: core's chat events (`components/admin/orchestration/chat/chat-events.ts`
 * reads them all), with the one tool result the listener can send typed.
 */
export const feedbackTurnEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    conversationId: z.string(),
    messageId: z.string().optional(),
  }),
  z.object({ type: z.literal('content'), delta: z.string() }),
  z.object({ type: z.literal('content_reset'), reason: z.string().optional() }),
  z.object({ type: z.literal('status'), message: z.string() }),
  z.object({
    type: z.literal('capability_result'),
    capabilitySlug: z.literal(PROPOSE_SUMMARY_SLUG),
    result: proposedSummarySchema,
  }),
  z.object({
    type: z.literal('capability_results'),
    results: z.array(
      z.object({ capabilitySlug: z.literal(PROPOSE_SUMMARY_SLUG), result: proposedSummarySchema })
    ),
  }),
  z.object({ type: z.literal('warning'), code: z.string().optional(), message: z.string() }),
  z.object({
    type: z.literal('budget_exceeded_per_turn'),
    code: z.literal('budget_exceeded_per_turn'),
    message: z.string(),
    usedUsd: z.number(),
    limitUsd: z.number(),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.object({ type: z.literal('done'), finishReason: z.string().optional() }),
]);
