/**
 * Tests: saved facts (t-109) — saving, listing by reach, editing, changing
 * reach and deleting.
 *
 * Real: the service and its reach query. Replaced: Prisma, by a small
 * stateful fake (`fake-facts.ts`) that evaluates the query's `where` over a
 * population of facts from two workspaces and several projects and reaches,
 * and refuses a row the reach CHECK would.
 *
 * @see lib/app/coaching/facts.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactsState } from '@/tests/unit/lib/app/coaching/fake-facts';

const state = vi.hoisted(() => ({ current: null as unknown as FactsState }));

vi.mock('@/lib/db/client', async () => {
  const { factTables, emptyFactsState } = await import('@/tests/unit/lib/app/coaching/fake-facts');
  state.current = emptyFactsState();
  return { prisma: factTables(state.current) };
});

import {
  MAX_WORKSPACE_FACTS,
  deleteFact,
  factsInReach,
  listProjectFacts,
  saveFact,
  updateFact,
} from '@/lib/app/coaching/facts';
import { runAsOrg } from '@/lib/tenancy/context';
import { APIError, NotFoundError, ValidationError } from '@/lib/api/errors';

const ORG = 'org-a';
const OTHER = 'org-b';
const inOrg = <T>(fn: () => Promise<T>) => runAsOrg(ORG, fn);

const at = (n: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, n));

function fact(id: string, over: Record<string, unknown>) {
  return {
    id,
    orgId: ORG,
    statement: `Statement ${id}.`,
    reach: 'PROJECT',
    projectId: 'p-1',
    originProjectId: 'p-1',
    source: 'COACHING',
    sourceAssessmentId: null,
    createdByUserId: 'user-1',
    createdAt: at(1),
    updatedAt: at(1),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  const s = state.current;
  s.projects.length = 0;
  s.assessments.length = 0;
  s.projects.push(
    { id: 'p-1', orgId: ORG, name: 'Launch' },
    { id: 'p-2', orgId: ORG, name: 'Help centre' },
    { id: 'p-x', orgId: OTHER, name: 'Theirs' }
  );
  s.assessments.push(
    { id: 'a-1', orgId: ORG, projectId: 'p-1' },
    { id: 'a-x', orgId: OTHER, projectId: 'p-x' }
  );
  // Every reach, in two projects and two workspaces.
  s.facts = [
    fact('own-1', { createdAt: at(5) }),
    fact('own-1-older', { createdAt: at(2) }),
    fact('own-2', { projectId: 'p-2', originProjectId: 'p-2', createdAt: at(6) }),
    fact('projects', { reach: 'PROJECTS', projectId: null, createdAt: at(7) }),
    fact('workspace', {
      reach: 'WORKSPACE',
      projectId: null,
      originProjectId: null,
      createdAt: at(8),
    }),
    fact('theirs-own', { orgId: OTHER, projectId: 'p-x', originProjectId: 'p-x' }),
    fact('theirs-all', {
      orgId: OTHER,
      reach: 'WORKSPACE',
      projectId: null,
      originProjectId: null,
    }),
  ];
});

const ids = (rows: ReadonlyArray<{ id?: unknown }>) => rows.map((r) => String(r.id));

describe('factsInReach', () => {
  it('gives a review in a project its own facts, then every project’s, then every review’s, newest first', async () => {
    expect(ids(await inOrg(() => factsInReach('p-1', 50)))).toEqual([
      'own-1',
      'own-1-older',
      'projects',
      'workspace',
    ]);
    expect(ids(await inOrg(() => factsInReach('p-2', 50)))).toEqual([
      'own-2',
      'projects',
      'workspace',
    ]);
  });

  it('gives a review in no project only the facts kept for every review', async () => {
    expect(ids(await inOrg(() => factsInReach(null, 50)))).toEqual(['workspace']);
  });

  it('never gives another workspace’s fact, whatever its reach', async () => {
    const seen = [
      ...(await inOrg(() => factsInReach('p-1', 50))),
      ...(await inOrg(() => factsInReach(null, 50))),
      // Another workspace's project id, asked from this one.
      ...(await inOrg(() => factsInReach('p-x', 50))),
    ];
    expect(ids(seen)).not.toContain('theirs-own');
    expect(ids(seen)).not.toContain('theirs-all');
  });

  it('keeps a fact’s place when it is edited: newest saved first, not newest changed', async () => {
    await inOrg(() => updateFact('p-1', 'own-1-older', { statement: 'Corrected.' }));

    expect(ids(await inOrg(() => factsInReach('p-1', 2)))).toEqual(['own-1', 'own-1-older']);
  });

  it('keeps to `take`', async () => {
    expect(ids(await inOrg(() => factsInReach('p-1', 2)))).toEqual(['own-1', 'own-1-older']);
  });
});

describe('listProjectFacts', () => {
  it('lists the facts in reach, each with the project it was saved in', async () => {
    const listed = await inOrg(() => listProjectFacts('p-2'));

    expect(ids(listed)).toEqual(['own-2', 'projects', 'workspace']);
    expect(listed[0]).toEqual({
      id: 'own-2',
      statement: 'Statement own-2.',
      reach: 'project',
      fromProject: { id: 'p-2', name: 'Help centre' },
      source: 'coaching',
      sourceAssessmentId: null,
      savedAt: at(6),
      updatedAt: at(1),
    });
    expect(listed[1]).toMatchObject({
      reach: 'projects',
      fromProject: { id: 'p-1', name: 'Launch' },
    });
    expect(listed[2]).toMatchObject({ reach: 'workspace', fromProject: null });
  });

  it('is 404 for another workspace’s project', async () => {
    await expect(inOrg(() => listProjectFacts('p-x'))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('updateFact', () => {
  it('changes a statement in reach', async () => {
    const updated = await inOrg(() =>
      updateFact('p-1', 'projects', { statement: 'Harlow & Finch cut errors by 40%.' })
    );

    expect(updated).toMatchObject({
      statement: 'Harlow & Finch cut errors by 40%.',
      reach: 'projects',
    });
  });

  it('widens a project’s own fact to every project, so another project’s reviews read it', async () => {
    await inOrg(() => updateFact('p-1', 'own-1', { reach: 'projects' }));

    expect(state.current.facts.find((f) => f.id === 'own-1')).toMatchObject({
      reach: 'PROJECTS',
      projectId: null,
      originProjectId: 'p-1',
    });
    expect(ids(await inOrg(() => factsInReach('p-2', 50)))).toContain('own-1');
    expect(ids(await inOrg(() => factsInReach(null, 50)))).not.toContain('own-1');
  });

  it('makes a fact kept for every review this project’s own, from another project’s page', async () => {
    const updated = await inOrg(() => updateFact('p-2', 'projects', { reach: 'project' }));

    expect(updated.reach).toBe('project');
    // Saved in p-1, now p-2's: the origin is unchanged.
    expect(updated.fromProject).toEqual({ id: 'p-1', name: 'Launch' });
    expect(state.current.facts.find((f) => f.id === 'projects')).toMatchObject({
      reach: 'PROJECT',
      projectId: 'p-2',
    });
    expect(ids(await inOrg(() => factsInReach('p-1', 50)))).not.toContain('projects');
  });

  it('is 404 for a fact out of the project’s reach, or another workspace’s, and changes nothing', async () => {
    const before = structuredClone(state.current.facts);

    await expect(
      inOrg(() => updateFact('p-1', 'own-2', { statement: 'Changed.' }))
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      inOrg(() => updateFact('p-1', 'theirs-all', { statement: 'Changed.' }))
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      inOrg(() => updateFact('p-x', 'theirs-own', { statement: 'Changed.' }))
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(state.current.facts).toEqual(before);
  });
});

describe('deleteFact', () => {
  it('takes a deleted fact’s words out of every review that read it, in this workspace only', async () => {
    const read = (ids: string[]) => ({
      brief: null,
      facts: ids.map((id) => ({ id, statement: `Statement ${id}.` })),
      documents: [],
      passages: [],
    });
    state.current.assessments.push(
      { id: 'a-read', orgId: ORG, projectContext: read(['workspace', 'projects']) },
      { id: 'a-other', orgId: ORG, projectContext: read(['projects']) },
      { id: 'a-none', orgId: ORG, projectContext: null },
      // The same id in another workspace's record is not this workspace's to change.
      { id: 'a-theirs', orgId: OTHER, projectContext: read(['workspace']) }
    );

    await inOrg(() => deleteFact('p-1', 'workspace'));

    const context = (id: string) =>
      state.current.assessments.find((a) => a.id === id)?.projectContext;
    expect(context('a-read')).toEqual(read(['projects']));
    expect(context('a-other')).toEqual(read(['projects']));
    expect(context('a-none')).toBeNull();
    expect(context('a-theirs')).toEqual(read(['workspace']));
  });

  it('changes no review’s record when the fact is out of reach', async () => {
    const record = {
      brief: null,
      facts: [{ id: 'own-1', statement: 'Statement own-1.' }],
      documents: [],
      passages: [],
    };
    state.current.assessments.push({ id: 'a-read', orgId: ORG, projectContext: record });

    await expect(inOrg(() => deleteFact('p-2', 'own-1'))).rejects.toBeInstanceOf(NotFoundError);

    expect(state.current.assessments.find((a) => a.id === 'a-read')?.projectContext).toEqual(
      record
    );
  });

  it('deletes a fact in reach', async () => {
    expect(await inOrg(() => deleteFact('p-2', 'workspace'))).toEqual({ id: 'workspace' });
    expect(ids(state.current.facts)).not.toContain('workspace');
  });

  it('is 404 for a fact out of reach, or another workspace’s, and deletes nothing', async () => {
    await expect(inOrg(() => deleteFact('p-2', 'own-1'))).rejects.toBeInstanceOf(NotFoundError);
    await expect(inOrg(() => deleteFact('p-1', 'theirs-all'))).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(state.current.facts).toHaveLength(7);
  });
});

describe('saveFact', () => {
  it('keeps a fact for its project by default, naming where it came from and who saved it', async () => {
    const saved = await inOrg(() =>
      saveFact(
        {
          statement: '  Sarah runs ops at Harlow & Finch.  ',
          projectId: 'p-1',
          sourceAssessmentId: 'a-1',
        },
        { userId: 'user-1' }
      )
    );

    expect(saved).toMatchObject({
      statement: 'Sarah runs ops at Harlow & Finch.',
      reach: 'project',
      fromProject: { id: 'p-1', name: 'Launch' },
      source: 'coaching',
      sourceAssessmentId: 'a-1',
    });
    expect(state.current.facts.find((f) => f.id === saved.id)).toMatchObject({
      orgId: ORG,
      reach: 'PROJECT',
      projectId: 'p-1',
      originProjectId: 'p-1',
      createdByUserId: 'user-1',
    });
  });

  it('keeps a fact from a review in no project for every review by default', async () => {
    const saved = await inOrg(() =>
      saveFact({ statement: 'We are in Leeds.', projectId: null }, { userId: null })
    );

    expect(saved.reach).toBe('workspace');
    expect(ids(await inOrg(() => factsInReach(null, 50)))).toContain(saved.id);
  });

  it('keeps a fact at the reach the writer chose', async () => {
    const saved = await inOrg(() =>
      saveFact(
        { statement: 'Our tone is plain.', projectId: 'p-1', reach: 'projects' },
        { userId: null }
      )
    );

    expect(state.current.facts.find((f) => f.id === saved.id)).toMatchObject({
      reach: 'PROJECTS',
      projectId: null,
      originProjectId: 'p-1',
    });
  });

  it('refuses an empty or too long statement, and project reach with no project', async () => {
    await expect(
      inOrg(() => saveFact({ statement: '   ', projectId: 'p-1' }, { userId: null }))
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      inOrg(() => saveFact({ statement: 'x'.repeat(501), projectId: 'p-1' }, { userId: null }))
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      inOrg(() =>
        saveFact({ statement: 'A fact.', projectId: null, reach: 'project' }, { userId: null })
      )
    ).rejects.toBeInstanceOf(ValidationError);
    expect(state.current.facts).toHaveLength(7);
  });

  it('refuses a project that is not the source review’s, and saves nothing', async () => {
    state.current.assessments.push({ id: 'a-p2', orgId: ORG, projectId: 'p-2' });

    await expect(
      inOrg(() =>
        saveFact(
          { statement: 'A fact.', projectId: 'p-1', sourceAssessmentId: 'a-p2' },
          { userId: null }
        )
      )
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      inOrg(() =>
        saveFact(
          { statement: 'A fact.', projectId: null, sourceAssessmentId: 'a-p2' },
          { userId: null }
        )
      )
    ).rejects.toBeInstanceOf(ValidationError);
    expect(state.current.facts).toHaveLength(7);
  });

  it('is 404 for another workspace’s project or review', async () => {
    await expect(
      inOrg(() => saveFact({ statement: 'A fact.', projectId: 'p-x' }, { userId: null }))
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      inOrg(() =>
        saveFact(
          { statement: 'A fact.', projectId: 'p-1', sourceAssessmentId: 'a-x' },
          { userId: null }
        )
      )
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(state.current.facts).toHaveLength(7);
  });

  it('refuses a save once the workspace keeps the most it may, counting only its own', async () => {
    // The other workspace's two do not count against this one.
    for (
      let i = state.current.facts.filter((f) => f.orgId === ORG).length;
      i < MAX_WORKSPACE_FACTS;
      i += 1
    ) {
      state.current.facts.push(fact(`filler-${i}`, {}));
    }

    const refused = inOrg(() =>
      saveFact({ statement: 'One more.', projectId: 'p-1' }, { userId: null })
    );

    await expect(refused).rejects.toBeInstanceOf(APIError);
    await expect(refused).rejects.toMatchObject({ code: 'TOO_MANY_FACTS', status: 409 });
  });
});
