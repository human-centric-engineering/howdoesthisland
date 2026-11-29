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
 * The rules on what a report is about, for a report sent and for its preview
 * (t-118): a `review` report names its review, a `rewrite` report both the
 * review and the rewrite, only a `rewrite` report names a rewrite, and a
 * section or item needs a review.
 */
function aboutRules(
  about: {
    kind: FeedbackKindWire;
    assessmentId?: string;
    rewriteId?: string;
    section?: string;
    item?: string;
  },
  ctx: z.RefinementCtx
): void {
  if ((about.kind === 'review' || about.kind === 'rewrite') && !about.assessmentId) {
    ctx.addIssue({
      code: 'custom',
      path: ['assessmentId'],
      message: `A ${about.kind} report names the review`,
    });
  }
  if (about.kind === 'rewrite' && !about.rewriteId) {
    ctx.addIssue({
      code: 'custom',
      path: ['rewriteId'],
      message: 'A rewrite report names the rewrite',
    });
  }
  if (about.kind !== 'rewrite' && about.rewriteId !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['rewriteId'],
      message: 'Only a rewrite report names a rewrite',
    });
  }
  if (about.assessmentId) return;
  for (const field of ['rewriteId', 'section', 'item'] as const) {
    if (about[field] !== undefined) {
      ctx.addIssue({ code: 'custom', path: [field], message: `${field} needs an assessmentId` });
    }
  }
}

/**
 * `POST /api/v1/feedback`. A report about a review names it; one about a
 * rewrite names both, and the rewrite must be the review's (and only a
 * `rewrite` report names one). A section or an item needs a review. So does
 * `contextAccess` on a note sent as written: with no review and no
 * conversation there is nothing to share.
 */
export const createFeedbackSchema = z
  .object({
    kind: feedbackKindSchema,
    message: z.string().trim().min(1).max(MAX_FEEDBACK_MESSAGE),
    assessmentId: id.optional(),
    rewriteId: id.optional(),
    section: reportSectionSchema.optional(),
    item: reportItemSchema.optional(),
    /**
     * Whether the team may see what it is about: the review with its copy,
     * the rewrite, and the conversation it came from (t-118). Off unless given.
     */
    contextAccess: z.boolean().optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    aboutRules(body, ctx);
    if (!body.assessmentId && body.contextAccess) {
      ctx.addIssue({
        code: 'custom',
        path: ['contextAccess'],
        message: 'A note about no review has nothing to share',
      });
    }
  });

export type CreateFeedbackBody = z.infer<typeof createFeedbackSchema>;

/** `PATCH /api/v1/feedback/{id}`: grant or withdraw the team's access to what it is about, and nothing else. */
export const updateFeedbackSchema = z.object({ contextAccess: z.boolean() }).strict();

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
  /** The feedback conversation it came from, or `null` (a note sent as written). */
  conversationId: z.string().nullable(),
  /**
   * Whether the team may see what it is about (t-118). Reads as off once
   * there is nothing left to share: no review, and no conversation.
   */
  contextAccess: z.boolean(),
  contextAccessChangedAt: z.iso.datetime().nullable(),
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
 * is the writer's opening message, and the team's access waits for the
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
    /** Whether the team may see what it is about, the conversation included (t-118). */
    contextAccess: z.boolean().optional(),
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

// ─── The feedback inbox (t-117) ─────────────────────────────────────────────

/** The admin inbox's page, and its routes. Platform admins only. */
export const ADMIN_FEEDBACK_PATH = '/admin/feedback';
export const ADMIN_FEEDBACK_ENDPOINT = '/api/v1/admin/feedback';

/** The most reports the inbox lists at once, newest first; `truncated` says more matched. */
export const ADMIN_FEEDBACK_LIST_LIMIT = 200;

/** The longest search the inbox takes, in characters. */
export const MAX_FEEDBACK_SEARCH = 100;

/** The longest note the team may put on a report's status, in characters. */
export const MAX_STATUS_NOTE = 1000;

/** A day, `YYYY-MM-DD`, read as a UTC day: a real one, so `2026-13-01` is refused. */
const day = z.iso.date('A day is a real YYYY-MM-DD date');

/**
 * `GET /api/v1/admin/feedback`: every filter is optional. `q` matches the
 * writer's words or the summary; `from` and `to` are UTC days, both included.
 */
export const adminFeedbackQuerySchema = z
  .object({
    kind: feedbackKindSchema.optional(),
    status: feedbackStatusSchema.optional(),
    frameworkVersionId: id.optional(),
    section: reportSectionSchema.optional(),
    from: day.optional(),
    to: day.optional(),
    q: z.string().trim().max(MAX_FEEDBACK_SEARCH).optional(),
    /** `yes`: only the reports marked as calibration candidates (t-119). */
    candidate: z.literal('yes').optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    message: 'The last day comes on or after the first',
  });

export type AdminFeedbackQuery = z.infer<typeof adminFeedbackQuerySchema>;

/**
 * What a report is about, as the inbox shows it. `review` is the review's
 * framework version, or `unavailable` when the report named a review that has
 * since been deleted or purged, or `none` when it never named one. Never the
 * review's content: that waits on the writer's agreement (t-118).
 */
export const adminFeedbackTargetSchema = z.object({
  review: z.discriminatedUnion('state', [
    z.object({ state: z.literal('none') }),
    z.object({ state: z.literal('unavailable') }),
    z.object({
      state: z.literal('present'),
      frameworkVersion: z.object({ id: z.string(), label: z.string() }),
    }),
  ]),
  section: reportSectionSchema.nullable(),
  item: z.string().nullable(),
  /** About a rewrite: still there, or since deleted. `null` when not about one. */
  rewrite: z.enum(['present', 'unavailable']).nullable(),
  /** The workspace it was sent from, by name, or `null` once that workspace is deleted. */
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
});

/** One report as the inbox shows it. Times are ISO strings on the wire. */
export const adminFeedbackReportSchema = z.object({
  id: z.string(),
  kind: feedbackKindSchema,
  message: z.string(),
  summary: z.string().nullable(),
  target: adminFeedbackTargetSchema,
  /** Whether the writer lets the team see what it is about (t-118), as the writer sees it. */
  contextAccess: z.boolean(),
  /**
   * The feedback conversation it came from, or `null` (a note sent as
   * written). The list says only that there was one; the conversation itself
   * is read with what the report is about, and only with the writer's
   * agreement (`GET /api/v1/admin/feedback/{id}/context`, t-118).
   */
  conversationId: z.string().nullable(),
  status: feedbackStatusSchema,
  statusNote: z.string().nullable(),
  statusChangedAt: z.iso.datetime().nullable(),
  /**
   * Whether the team may mark it as a calibration candidate now (t-119): the
   * writer agreed, the review is still there and the writer is still in its
   * workspace. The route also needs the review to have its report.
   */
  canMarkCandidate: z.boolean(),
  /** Its calibration candidate mark (t-119), or `null` when it is not one. */
  calibration: z
    .object({
      note: z.string(),
      markedAt: z.iso.datetime(),
      /**
       * Whether the team can still see the review. `false` once the writer
       * withdrew, left the workspace or was erased, or the review is gone:
       * the mark stays, and it must not be made into a case.
       */
      stillShared: z.boolean(),
    })
    .nullable(),
  createdAt: z.iso.datetime(),
  /**
   * The version of what the team writes on a report (its status and note,
   * and its calibration mark and note), sent back as `If-Match` by
   * `PATCH /api/v1/admin/feedback/{id}` and the candidate routes
   * (`lib/api/record-version.ts`). It changes when erasure scrubs a note.
   */
  version: z.string(),
});

export type AdminFeedbackReport = z.infer<typeof adminFeedbackReportSchema>;

export const adminFeedbackListSchema = z.object({
  reports: z.array(adminFeedbackReportSchema),
  truncated: z.boolean(),
  /** Every framework version, newest first, for the inbox's filter. */
  frameworkVersions: z.array(z.object({ id: z.string(), label: z.string() })),
});

export type AdminFeedbackList = z.infer<typeof adminFeedbackListSchema>;

/**
 * `PATCH /api/v1/admin/feedback/{id}`: move a report to `status`. `note`
 * replaces the note, `null` or an empty one clears it, and leaving it out
 * keeps it. The status may be the one it has, to change only the note. Sent
 * with `If-Match`: the report's `version` as it was read.
 */
export const updateFeedbackStatusSchema = z
  .object({
    status: feedbackStatusSchema,
    note: z
      .string()
      .trim()
      .max(MAX_STATUS_NOTE)
      .nullable()
      .optional()
      .transform((note) => (note === '' ? null : note)),
  })
  .strict();

export type UpdateFeedbackStatusBody = z.infer<typeof updateFeedbackStatusSchema>;

// ─── Calibration candidates (t-119) ─────────────────────────────────────────

/** The longest note on what the judges should have said, in characters. */
export const MAX_CALIBRATION_NOTE = 1000;

/**
 * `PUT /api/v1/admin/feedback/{id}/calibration`: mark it as a calibration
 * candidate, or change the note on one. The note says what the judges should
 * have said, in the team's own words. Sent with `If-Match`.
 */
export const markCandidateSchema = z
  .object({
    note: z
      .string()
      .trim()
      .min(1, 'Say what the judges should have said')
      .max(MAX_CALIBRATION_NOTE),
  })
  .strict();

export type MarkCandidateBody = z.infer<typeof markCandidateSchema>;

export const adminFeedbackCalibrationEndpoint = (id: string): string =>
  `${ADMIN_FEEDBACK_ENDPOINT}/${encodeURIComponent(id)}/calibration`;

// ─── What a report is about, shared with the writer's agreement (t-118) ────

/**
 * One turn of a feedback conversation as the team sees it: what the writer
 * said and what the listener answered, never a tool call.
 */
export const contextTurnSchema = z.object({
  from: z.enum(['writer', 'listener']),
  text: z.string(),
  at: z.iso.datetime(),
});

export type ContextTurn = z.infer<typeof contextTurnSchema>;

/**
 * What a report is about, as the team would see it: the same for the
 * writer's preview and the admin's view (`lib/app/feedback/context.ts`).
 *
 * - `review`: the review as a share link serves it (`shareableAssessment`,
 *   `lib/app/reports/share/service.ts`): the report's fields and the copy,
 *   nothing of the workspace's (no cost, project, source or context). Never
 *   the model, which is IP (t-67): the page reads that in process. `none`
 *   when the report named no review; `unavailable` once it is deleted or
 *   purged, or its writer has left the workspace; `not_ready` while it has
 *   no report (still running, failed or cancelled).
 * - `rewrite`: the rewrite a `rewrite` report is about, its focus and draft.
 * - `conversation`: the feedback conversation's turns, when there was one.
 */
export const feedbackContextSchema = z.object({
  about: z.object({
    kind: feedbackKindSchema,
    section: reportSectionSchema.nullable(),
    item: z.string().nullable(),
  }),
  review: z.discriminatedUnion('state', [
    z.object({ state: z.literal('none') }),
    z.object({ state: z.literal('unavailable') }),
    z.object({ state: z.literal('not_ready') }),
    z.object({ state: z.literal('shown'), assessment: z.unknown() }),
  ]),
  rewrite: z.discriminatedUnion('state', [
    z.object({ state: z.literal('none') }),
    z.object({ state: z.literal('unavailable') }),
    z.object({ state: z.literal('shown'), focus: z.string(), draft: z.string() }),
  ]),
  conversation: z.discriminatedUnion('state', [
    z.object({ state: z.literal('none') }),
    z.object({ state: z.literal('unavailable') }),
    z.object({ state: z.literal('shown'), turns: z.array(contextTurnSchema) }),
  ]),
});

export type FeedbackContextWire = z.infer<typeof feedbackContextSchema>;

/**
 * Why the team cannot see what a report is about:
 * - `not_granted`: the writer never turned the agreement on;
 * - `withdrawn`: they turned it off;
 * - `writer_left`: they are no longer a member of the workspace it was sent
 *   from, which counts as withdrawing it (owner ruling, 2026-11-29);
 * - `writer_erased`: their account was erased;
 * - `nothing_left`: the review is deleted or purged and there was no
 *   conversation, so nothing is left to show.
 *
 * A writer who has left a report that also has a conversation is not
 * refused: the review and rewrite read as unavailable, and the conversation,
 * which is theirs, is still shown.
 */
export const CONTEXT_REFUSALS = [
  'not_granted',
  'withdrawn',
  'writer_left',
  'writer_erased',
  'nothing_left',
] as const;

export type ContextRefusal = (typeof CONTEXT_REFUSALS)[number];

/** `GET /api/v1/admin/feedback/{id}/context`: what it is about, or why the team cannot see it. */
export const adminFeedbackContextSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('shown'), context: feedbackContextSchema }),
  z.object({ state: z.literal('refused'), reason: z.enum(CONTEXT_REFUSALS) }),
]);

export type AdminFeedbackContext = z.infer<typeof adminFeedbackContextSchema>;

/**
 * `GET /api/v1/feedback/preview`: what the team would see of a report not
 * sent yet, so the writer can look before agreeing. Either what a note sent
 * as written would be about (the fields a report is stored with, bar the
 * note), or `conversationId` alone: the writer's own feedback conversation,
 * which already holds what it is about.
 */
export const feedbackPreviewQuerySchema = z
  .object({
    conversationId: id.optional(),
    kind: feedbackKindSchema.optional(),
    assessmentId: id.optional(),
    rewriteId: id.optional(),
    section: reportSectionSchema.optional(),
    item: reportItemSchema.optional(),
  })
  .strict()
  // One object, not a union, so the API document lists every parameter; the
  // either-or is held here.
  .superRefine((query, ctx) => {
    if (query.conversationId !== undefined) {
      for (const field of ['kind', 'assessmentId', 'rewriteId', 'section', 'item'] as const) {
        if (query[field] !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: 'A conversation already holds what it is about',
          });
        }
      }
      return;
    }
    if (query.kind === undefined) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'Say what kind of note it is' });
      return;
    }
    // What sending it as written would accept, so the preview never shows a
    // report that could not be sent.
    aboutRules({ ...query, kind: query.kind }, ctx);
  });

export type FeedbackPreviewQuery = z.infer<typeof feedbackPreviewQuerySchema>;

/** Where a writer looks at what the team would see: before sending, and for a report sent. */
export const FEEDBACK_PREVIEW_PATH = '/feedback/preview';
export const yourFeedbackSharedPath = (id: string): string =>
  `/settings/feedback/${encodeURIComponent(id)}/shared`;
export const adminFeedbackContextPath = (id: string): string =>
  `${ADMIN_FEEDBACK_PATH}/${encodeURIComponent(id)}`;
