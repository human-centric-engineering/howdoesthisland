/**
 * A review's gaps on the wire (t-108): `GET /api/v1/assessments/{id}/gaps`,
 * for the route registry and for a client to parse with.
 */
import { z } from 'zod';

/** `GapSource` in `gaps.ts`: where in the report a gap came from, by the report's own numbering. */
export const gapSourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('placeholder'),
    rewriteId: z.string(),
    placeholderId: z.string(),
  }),
  z.object({ kind: z.literal('recommendation'), number: z.number().int() }),
  z.object({ kind: z.literal('note'), number: z.number().int() }),
  /** The appeal's id, as the report's "How it lands" lists it. */
  z.object({ kind: z.literal('appeal'), appeal: z.string() }),
  z.object({
    kind: z.literal('brief'),
    field: z.enum(['offer', 'audience', 'voice', 'markets', 'goals']),
  }),
]);

/** `Gap` in `gaps.ts`. */
export const gapSchema = z.object({
  id: z.string(),
  missing: z.string(),
  question: z.string(),
  why: z.string(),
  found: z.array(z.string()),
  sources: z.array(gapSourceSchema),
});

/** `GapsView` in `service.ts`. */
export const gapsSchema = z.object({
  assessmentId: z.string(),
  gaps: z.array(gapSchema),
});

// ─── Saved facts (t-109) ─────────────────────────────────────────────────────

/** The longest a fact's statement may be, in characters. */
export const MAX_FACT_STATEMENT = 500;

/**
 * Which reviews read a fact: `project`, the reviews in its project (the
 * default); `projects`, a review in any of the workspace's projects;
 * `workspace`, every review in the workspace, in a project or not.
 */
export const factReachSchema = z.enum(['project', 'projects', 'workspace']);

export type FactReachWire = z.infer<typeof factReachSchema>;

/** A statement as a request gives it: trimmed, and not empty. */
export const factStatementSchema = z.string().trim().min(1).max(MAX_FACT_STATEMENT);

/** One saved fact. Times are ISO strings on the wire. */
export const factSchema = z.object({
  id: z.string(),
  statement: z.string(),
  reach: factReachSchema,
  /** The project it was saved in, or null: a review in no project, or a project since deleted. */
  fromProject: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** How it was saved. */
  source: z.enum(['coaching']),
  /** The review whose coaching gave it, or null once that review is deleted or purged. */
  sourceAssessmentId: z.string().nullable(),
  savedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type FactWire = z.infer<typeof factSchema>;

/** PATCH /api/v1/projects/{id}/facts/{factId}: a new statement, a new reach, or both. */
export const updateFactSchema = z
  .strictObject({ statement: factStatementSchema.optional(), reach: factReachSchema.optional() })
  .refine((body) => body.statement !== undefined || body.reach !== undefined, {
    message: 'Give a statement, a reach, or both.',
  });

export type UpdateFactBody = z.infer<typeof updateFactSchema>;

export const factParamSchema = z.object({
  id: z.string().min(1).max(64),
  factId: z.string().min(1).max(64),
});

/** DELETE …/facts/{factId}. */
export const deletedFactSchema = z.object({ id: z.string() });
