/**
 * The facts a writer confirms while being coached (t-109,
 * `.context/app/coaching.md` "Saved facts"): a customer's result, a reader's
 * objection, someone's role. Kept so the next review in reach is given them
 * (`lib/app/projects/context.ts`) rather than asking again.
 *
 * **Reach is the writer's**, and can change at any time:
 * - `project` (the default): the reviews in the project it is kept in;
 * - `projects`: a review in any of the workspace's projects;
 * - `workspace`: every review in the workspace, in a project or not.
 *
 * **Reach is enforced in the query** ({@link reachWhere}), never by filtering
 * rows afterwards: every read, edit and delete here names the workspace the
 * guard entered and the reach of the project or review asking, so a fact out
 * of reach, or another workspace's, is never returned and reads as not found.
 *
 * **Saved only through {@link saveFact}**, which the coach calls (t-110) once
 * the writer accepts. There is no public create route. The routes list, edit
 * and delete (`app/api/v1/projects/[id]/facts/`).
 *
 * In the database `projectId` is set exactly when the reach is `PROJECT` (a
 * CHECK), and cascades, so deleting a project takes its own facts; the origin
 * (`originProjectId`) sets null, so a fact with wider reach outlives it. A
 * fact made a project's from another project's page becomes that project's.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { APIError, NotFoundError, ValidationError } from '@/lib/api/errors';
import { prisma } from '@/lib/db/client';
import { requireOrgId } from '@/lib/tenancy/context';
import {
  factReachSchema,
  factStatementSchema,
  MAX_FACT_STATEMENT,
  type FactReachWire,
  type UpdateFactBody,
} from '@/lib/app/coaching/wire';

/** The most facts a workspace keeps. A save past it is refused (409 `TOO_MANY_FACTS`). */
export const MAX_WORKSPACE_FACTS = 500;

type DbReach = 'PROJECT' | 'PROJECTS' | 'WORKSPACE';

const TO_DB: Record<FactReachWire, DbReach> = {
  project: 'PROJECT',
  projects: 'PROJECTS',
  workspace: 'WORKSPACE',
};

const FROM_DB: Record<DbReach, FactReachWire> = {
  PROJECT: 'project',
  PROJECTS: 'projects',
  WORKSPACE: 'workspace',
};

/**
 * The facts in reach of a review in `projectId`, or of one in no project
 * (`null`), within `orgId`: a project's own, those for every project, and
 * those for every review. A review in no project reads only the last.
 */
export function reachWhere(orgId: string, projectId: string | null): Prisma.CoachingFactWhereInput {
  if (projectId === null) return { orgId, reach: 'WORKSPACE' };
  return {
    orgId,
    OR: [{ reach: 'PROJECT', projectId }, { reach: { in: ['PROJECTS', 'WORKSPACE'] } }],
  };
}

/**
 * Narrowest reach first (the enum's own order: a project's own facts, then
 * every project's, then every review's), then the most recently saved: an
 * edit does not move a fact up.
 * The order the reviewers read them in, and the order a budget keeps them by.
 */
const READ_ORDER: Prisma.CoachingFactOrderByWithRelationInput[] = [
  { reach: 'asc' },
  { createdAt: 'desc' },
  { id: 'asc' },
];

/** A fact as a review's context reads it. */
export interface FactForContext {
  id: string;
  statement: string;
}

/**
 * The facts a review in `projectId` (or in none) is given, as they are now,
 * in {@link READ_ORDER}, at most `take`. Runs in the caller's tenant context.
 */
export async function factsInReach(
  projectId: string | null,
  take: number
): Promise<FactForContext[]> {
  const orgId = requireOrgId();
  return prisma.coachingFact.findMany({
    where: reachWhere(orgId, projectId),
    orderBy: READ_ORDER,
    take,
    select: { id: true, statement: true },
  });
}

/** One saved fact, as the routes answer with it (`factSchema`). */
export interface FactView {
  id: string;
  statement: string;
  reach: FactReachWire;
  fromProject: { id: string; name: string } | null;
  source: 'coaching';
  sourceAssessmentId: string | null;
  savedAt: Date;
  updatedAt: Date;
}

const VIEW_SELECT = {
  id: true,
  statement: true,
  reach: true,
  source: true,
  sourceAssessmentId: true,
  createdAt: true,
  updatedAt: true,
  originProject: { select: { id: true, name: true } },
} satisfies Prisma.CoachingFactSelect;

type ViewRow = Prisma.CoachingFactGetPayload<{ select: typeof VIEW_SELECT }>;

function toView(row: ViewRow): FactView {
  return {
    id: row.id,
    statement: row.statement,
    reach: FROM_DB[row.reach],
    fromProject: row.originProject,
    source: 'coaching',
    sourceAssessmentId: row.sourceAssessmentId,
    savedAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The project in this workspace, or 404 (another workspace's reads the same). */
async function requireProject(projectId: string, orgId: string): Promise<void> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, orgId },
    select: { id: true },
  });
  if (!project) throw new NotFoundError('Project not found');
}

/**
 * The facts a review in the project reads, in {@link READ_ORDER}: its own,
 * then every project's, then every review's. One query, the saving project's
 * name with each. 404 for a project not in this workspace.
 */
export async function listProjectFacts(projectId: string): Promise<FactView[]> {
  const orgId = requireOrgId();
  await requireProject(projectId, orgId);
  const rows = await prisma.coachingFact.findMany({
    where: reachWhere(orgId, projectId),
    orderBy: READ_ORDER,
    select: VIEW_SELECT,
  });
  return rows.map(toView);
}

/**
 * Change a fact in reach of the project: its statement, its reach, or both.
 * Reach `project` makes it this project's own, whichever project it came
 * from. The write is conditional on the reach, so a fact out of reach, gone,
 * or another workspace's is 404, as is a project not in this workspace.
 */
export async function updateFact(
  projectId: string,
  factId: string,
  body: UpdateFactBody
): Promise<FactView> {
  const orgId = requireOrgId();
  await requireProject(projectId, orgId);
  const data: Prisma.CoachingFactUncheckedUpdateManyInput = {};
  if (body.statement !== undefined) data.statement = body.statement;
  if (body.reach !== undefined) {
    data.reach = TO_DB[body.reach];
    // Set exactly for project reach (the CHECK): this project's, or none.
    data.projectId = body.reach === 'project' ? projectId : null;
  }
  const { count } = await prisma.coachingFact.updateMany({
    where: { id: factId, ...reachWhere(orgId, projectId) },
    data,
  });
  if (count === 0) throw new NotFoundError('Fact not found');
  // Read by id in the workspace, not by reach: a fact just made another
  // project's own is no longer in this project's reach, but was just changed here.
  const row = await prisma.coachingFact.findFirst({
    where: { id: factId, orgId },
    select: VIEW_SELECT,
  });
  if (!row) throw new NotFoundError('Fact not found');
  return toView(row);
}

/**
 * Delete a fact in reach of the project, and take it out of the record of
 * what each review read. 404 as {@link updateFact}.
 *
 * A review records the facts it read, words and all (`contextUsed.facts`),
 * and a fact may be about someone outside the workspace, so deleting one
 * takes it out of those records too, in the same transaction: the API, the
 * org export and a re-driven run then read it nowhere. An edit does not:
 * older reviews keep the words they read, which is what they were given.
 * A review gathering its context in the same moment may still store the
 * fact it read just before the delete. And what a reviewer or the editor
 * wrote (a note, a recommendation, a rewritten draft) may quote the fact in
 * its own words: that text is theirs, and is not changed.
 */
export async function deleteFact(projectId: string, factId: string): Promise<{ id: string }> {
  const orgId = requireOrgId();
  await requireProject(projectId, orgId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.coachingFact.deleteMany({
      where: { id: factId, ...reachWhere(orgId, projectId) },
    });
    if (count === 0) throw new NotFoundError('Fact not found');
    // Only this workspace's reviews whose record names the fact, read and
    // rewritten through the client, so the workspace filter is the app's own
    // as well as row isolation's.
    const reviews = await tx.assessment.findMany({
      where: { orgId, projectContext: { path: ['facts'], array_contains: [{ id: factId }] } },
      select: { id: true, projectContext: true },
    });
    for (const review of reviews) {
      const record = storedRecordSchema.safeParse(review.projectContext);
      // The filter found the fact in it, so a record this cannot read is not one this wrote.
      if (!record.success) continue;
      await tx.assessment.updateMany({
        where: { id: review.id, orgId },
        data: {
          projectContext: {
            ...record.data,
            facts: record.data.facts.filter((fact) => fact.id !== factId),
          },
        },
      });
    }
  });
  return { id: factId };
}

/**
 * A review's stored context record (`Assessment.projectContext`), as much as
 * a delete needs: its facts by id, everything else kept as it is.
 */
const storedRecordSchema = z
  .object({ facts: z.array(z.object({ id: z.string() }).catchall(z.json())) })
  .catchall(z.json());

/** What {@link saveFact} takes. */
export interface SaveFactInput {
  /** The fact, in the writer's words. Trimmed; at most `MAX_FACT_STATEMENT` characters. */
  statement: string;
  /** The project it was confirmed in, or `null` for a review in no project. */
  projectId: string | null;
  /**
   * Its reach. Defaults to `project` in a project and `workspace` outside one,
   * so the review it came from would read it. `project` needs a project.
   */
  reach?: FactReachWire;
  /** The review whose coaching gave it, if any. */
  sourceAssessmentId?: string | null;
}

/**
 * Save a fact the writer has accepted (the coach, t-110). Not behind a route.
 * Throws 400 for a statement that does not fit, `project` reach with no
 * project, or a project that is not the source review's, 404 for a project or review not in this workspace, and 409
 * `TOO_MANY_FACTS` once the workspace keeps {@link MAX_WORKSPACE_FACTS}.
 * The cap is read before the write, so two saves racing at the cap may both
 * land: it bounds a workspace's store, it is not an exact count.
 */
export async function saveFact(
  input: SaveFactInput,
  who: { userId: string | null }
): Promise<FactView> {
  const orgId = requireOrgId();
  const statement = factStatementSchema.safeParse(input.statement);
  if (!statement.success) {
    throw new ValidationError(
      `A fact needs a statement of 1 to ${MAX_FACT_STATEMENT} characters.`,
      {
        statement: statement.error.issues.map((i) => i.message),
      }
    );
  }
  const reach = factReachSchema.parse(
    input.reach ?? (input.projectId === null ? 'workspace' : 'project')
  );
  if (reach === 'project' && input.projectId === null) {
    throw new ValidationError('A fact kept for one project needs a project.', {
      reach: ['A review in no project can keep a fact for every project, or every review.'],
    });
  }
  if (input.projectId !== null) await requireProject(input.projectId, orgId);
  const sourceAssessmentId = input.sourceAssessmentId ?? null;
  if (sourceAssessmentId !== null) {
    const review = await prisma.assessment.findFirst({
      where: { id: sourceAssessmentId, orgId },
      select: { id: true, projectId: true },
    });
    if (!review) throw new NotFoundError('Assessment not found');
    // Where it came from is one place: the review's project, or none.
    if (review.projectId !== input.projectId) {
      throw new ValidationError('A fact is saved in the project of the review it came from.', {
        projectId: [review.projectId ?? 'none'],
      });
    }
  }
  const held = await prisma.coachingFact.count({ where: { orgId } });
  if (held >= MAX_WORKSPACE_FACTS) {
    throw new APIError(
      `This workspace keeps ${MAX_WORKSPACE_FACTS} facts, the most it may. Delete some from a project's page first.`,
      'TOO_MANY_FACTS',
      409
    );
  }
  const row = await prisma.coachingFact.create({
    data: {
      orgId,
      statement: statement.data,
      reach: TO_DB[reach],
      projectId: reach === 'project' ? input.projectId : null,
      originProjectId: input.projectId,
      source: 'COACHING',
      sourceAssessmentId,
      createdByUserId: who.userId,
    },
    select: VIEW_SELECT,
  });
  return toView(row);
}
