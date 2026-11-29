/**
 * Tests: what a feedback report is about, as the team would see it (t-118).
 *
 * Real: the builder, its refusal rules and `assertTargetInWorkspace`.
 * Replaced: Prisma, by a small stateful fake of the tables the builder reads
 * that honours `where` (so a wrong-id read returns the wrong row, or none,
 * over a population of several writers, workspaces and conversations),
 * the tenancy wrappers (passthrough), the review reader and the model loader.
 *
 * @see lib/app/feedback/context.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '@/lib/api/errors';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  reports: [] as Row[],
  memberships: [] as Row[],
  assessments: [] as Row[],
  rewrites: [] as Row[],
  messages: [] as Row[],
  conversations: [] as Row[],
  /** Every `where` a read sent, by table. */
  wheres: { rewrite: [] as unknown[], message: [] as unknown[], report: [] as unknown[] },
  acting: 'org-a',
  listener: null as { id: string } | null,
  readAssessmentIds: [] as string[],
}));

vi.mock('@/lib/db/client', () => {
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (cond !== null && typeof cond === 'object' && 'in' in cond) {
        return (cond.in as unknown[]).includes(row[key]);
      }
      if (key === 'conversation') {
        const conv = state.conversations.find((c) => c.id === row.conversationId);
        return !!conv && matches(conv, cond as Row);
      }
      return row[key] === cond;
    });
  return {
    prisma: {
      feedbackReport: {
        findFirst: vi.fn(async ({ where }: { where: Row }) => {
          state.wheres.report.push(where);
          return state.reports.find((r) => matches(r, where)) ?? null;
        }),
      },
      orgMembership: {
        findUnique: vi.fn(
          async ({ where }: { where: { orgId_userId: { orgId: string; userId: string } } }) =>
            state.memberships.find(
              (m) => m.orgId === where.orgId_userId.orgId && m.userId === where.orgId_userId.userId
            ) ?? null
        ),
      },
      assessment: {
        findFirst: vi.fn(
          async ({ where }: { where: Row }) =>
            state.assessments.find((a) => matches(a, where)) ?? null
        ),
      },
      rewrite: {
        findFirst: vi.fn(async ({ where }: { where: Row }) => {
          state.wheres.rewrite.push(where);
          return state.rewrites.find((r) => matches(r, where)) ?? null;
        }),
      },
      aiMessage: {
        findMany: vi.fn(async ({ where }: { where: Row }) => {
          state.wheres.message.push(where);
          return state.messages
            .filter((m) => matches(m, where))
            .sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime());
        }),
      },
    },
  };
});

vi.mock('@/lib/tenancy/context', () => ({
  runAsOrg: vi.fn(async (_org: string, fn: () => unknown) => fn()),
  runAsSystem: vi.fn(async (_why: string, fn: () => unknown) => fn()),
  requireOrgId: vi.fn(() => state.acting),
}));

vi.mock('@/lib/app/assessments/api/views', () => ({
  readAssessment: vi.fn(async (id: string) => {
    state.readAssessmentIds.push(id);
    return state.assessments.find((a) => a.id === id && a.readable !== false) ?? null;
  }),
}));

vi.mock('@/lib/app/reports/pdf/print-source', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/app/reports/pdf/print-source')>();
  return {
    ...actual,
    loadModelDocument: vi.fn(async (slug: string, version: string) =>
      slug === 'persuasion' ? { slug, version, sections: ['verdict'] } : null
    ),
  };
});

vi.mock('@/lib/app/feedback/conversation', () => ({
  asPlatform: vi.fn(async (fn: () => unknown) => fn()),
  findListener: vi.fn(async () => state.listener),
  findListenerConversation: vi.fn(
    async (userId: string, listenerId: string, conversationId: string) => {
      const conv = state.conversations.find(
        (c) => c.id === conversationId && c.userId === userId && listenerId === 'listener-1'
      );
      return conv ? { id: conv.id, about: conv.about } : null;
    }
  ),
}));

import { hasAnythingShown, previewContext, reportContext } from '@/lib/app/feedback/context';
import { loadModelDocument } from '@/lib/app/reports/pdf/print-source';
import { shareableAssessment } from '@/lib/app/reports/share/service';
import { apiAssessment } from '@/tests/unit/lib/app/reports/fixtures';

const ALICE = 'user-alice';
const BOB = 'user-bob';
const WS_A = 'org-a';
const WS_B = 'org-b';
const SENT = new Date('2026-11-28T10:00:00.000Z');
const at = (n: number) => new Date(Date.UTC(2026, 10, 28, 10, 0, n));

function report(id: string, over: Row = {}): Row {
  return {
    id,
    userId: ALICE,
    workspaceId: WS_A,
    kind: 'REVIEW',
    assessmentId: `as-${id}`,
    namedReview: true,
    rewriteId: null,
    section: 'verdict',
    item: null,
    conversationId: `conv-${id}`,
    contextAccess: true,
    contextAccessChangedAt: SENT,
    ...over,
  };
}

/** A finished review as `readAssessment` returns it, with fields a share must not carry. */
function assessment(id: string, orgId = WS_A): Row {
  return {
    ...apiAssessment({
      id,
      title: `Review ${id}`,
      costUsd: 9.99,
      projectId: 'proj-secret',
      source: {
        kind: 'url',
        url: 'https://intranet.example.com/draft?preview=s3cret',
        fileName: null,
      },
    }),
    orgId,
  };
}

function message(id: string, conversationId: string, role: string, content: string, n: number) {
  return { id, conversationId, role, content, createdAt: at(n) };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.acting = WS_A;
  state.listener = { id: 'listener-1' };
  state.readAssessmentIds = [];
  state.wheres = { rewrite: [], message: [], report: [] };
  // Three writers' reports in two workspaces, each with its own review,
  // rewrite and conversation, so a read by the wrong id returns the wrong thing.
  state.reports = [
    report('r1'),
    report('r2', { userId: BOB, workspaceId: WS_B }),
    report('r3', { kind: 'REWRITE', rewriteId: 'rw-r3' }),
  ];
  state.memberships = [
    { orgId: WS_A, userId: ALICE },
    { orgId: WS_B, userId: BOB },
  ];
  state.assessments = [assessment('as-r1'), assessment('as-r2', WS_B), assessment('as-r3')];
  state.rewrites = [
    { id: 'rw-r3', assessmentId: 'as-r3', orgId: WS_A, focus: 'tone', draft: 'Rewritten r3' },
    { id: 'rw-other', assessmentId: 'as-r1', orgId: WS_A, focus: 'other', draft: 'Not r3' },
  ];
  state.conversations = [
    { id: 'conv-r1', userId: ALICE },
    { id: 'conv-r2', userId: BOB },
    { id: 'conv-r3', userId: ALICE },
  ];
  state.messages = [
    message('m1', 'conv-r1', 'user', 'Alice r1 said this', 1),
    message('m2', 'conv-r1', 'assistant', 'Listener r1 answered', 2),
    message('m3', 'conv-r2', 'user', 'Bob r2 said this', 1),
    message('m4', 'conv-r3', 'user', 'Alice r3 said this', 1),
  ];
});

describe('reportContext', () => {
  it('shows the review with its copy, and the conversation, of the report asked for', async () => {
    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    const { context } = answer;
    expect(context.about).toEqual({ kind: 'review', section: 'verdict', item: null });
    expect(context.review).toMatchObject({
      state: 'shown',
      assessment: { title: 'Review as-r1', text: expect.any(String) },
    });
    expect(context.rewrite).toEqual({ state: 'none' });
    expect(context.conversation).toEqual({
      state: 'shown',
      turns: [
        { from: 'writer', text: 'Alice r1 said this', at: at(1).toISOString() },
        { from: 'listener', text: 'Listener r1 answered', at: at(2).toISOString() },
      ],
    });
  });

  it('never exposes another review, rewrite or conversation than the report’s own', async () => {
    const answer = await reportContext('r3', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    // Only r3's review was read, and by its id.
    expect(state.readAssessmentIds).toEqual(['as-r3']);
    expect(answer.context.review).toMatchObject({ assessment: { title: 'Review as-r3' } });
    // Its rewrite, by id within its review and workspace; not the other rewrite.
    expect(state.wheres.rewrite).toEqual([{ id: 'rw-r3', assessmentId: 'as-r3', orgId: WS_A }]);
    expect(answer.context.rewrite).toEqual({
      state: 'shown',
      focus: 'tone',
      draft: 'Rewritten r3',
    });
    // Its conversation, as the writer's own.
    expect(state.wheres.message).toEqual([
      {
        conversationId: 'conv-r3',
        conversation: { userId: ALICE },
        role: { in: ['user', 'assistant'] },
      },
    ]);
    expect(JSON.stringify(answer)).not.toContain('Alice r1');
    expect(JSON.stringify(answer)).not.toContain('Bob');
    expect(JSON.stringify(answer)).not.toContain('Not r3');
  });

  it('reads the conversation as the writer’s, so another writer’s id shows nothing of it', async () => {
    // r1 points at Bob's conversation by mistake: it is not Alice's, so it is not read.
    state.reports[0].conversationId = 'conv-r2';

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.conversation).toEqual({ state: 'unavailable' });
    expect(JSON.stringify(answer)).not.toContain('Bob r2');
  });

  it('shows a report with no review as its conversation only, the review none', async () => {
    state.reports[0] = report('r1', { kind: 'REQUEST', assessmentId: null, namedReview: false });

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'none' });
    expect(answer.context.conversation.state).toBe('shown');
    expect(state.readAssessmentIds).toEqual([]);
  });

  it('refuses a report never granted as not_granted', async () => {
    state.reports[0] = report('r1', { contextAccess: false, contextAccessChangedAt: null });

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'not_granted',
    });
    expect(state.readAssessmentIds).toEqual([]);
    expect(state.wheres.message).toEqual([]);
  });

  it('refuses a report whose grant was withdrawn as withdrawn, reading nothing', async () => {
    state.reports[0] = report('r1', { contextAccess: false, contextAccessChangedAt: SENT });

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'withdrawn',
    });
    expect(state.readAssessmentIds).toEqual([]);
    expect(state.wheres.message).toEqual([]);
  });

  it('refuses an erased writer’s report as writer_erased, even with the agreement on', async () => {
    state.reports[0] = report('r1', { userId: null });

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'writer_erased',
    });
    expect(state.wheres.message).toEqual([]);
  });

  it('refuses a writer who has left, with no conversation to show, as writer_left, reading nothing', async () => {
    state.reports[0] = report('r1', { conversationId: null });
    state.memberships = state.memberships.filter((m) => m.userId !== ALICE);

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'writer_left',
    });
    expect(state.readAssessmentIds).toEqual([]);
    expect(state.wheres.message).toEqual([]);
  });

  it('shows only the conversation of a writer who has left, the review and rewrite unavailable', async () => {
    state.memberships = state.memberships.filter((m) => m.userId !== ALICE);

    const answer = await reportContext('r3', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'unavailable' });
    expect(answer.context.rewrite).toEqual({ state: 'unavailable' });
    expect(answer.context.conversation).toEqual({
      state: 'shown',
      turns: [{ from: 'writer', text: 'Alice r3 said this', at: at(1).toISOString() }],
    });
    // The workspace's review and rewrite are not read at all.
    expect(state.readAssessmentIds).toEqual([]);
    expect(state.wheres.rewrite).toEqual([]);
    expect(JSON.stringify(answer)).not.toContain('Review as-r3');
  });

  it('shows a report with only a conversation after its writer has left the workspace', async () => {
    // The conversation is the writer's own: leaving withdraws the workspace's
    // review, not it (and a grant on it can be made from anywhere).
    state.reports[0] = report('r1', { assessmentId: null, namedReview: false });
    state.memberships = state.memberships.filter((m) => m.userId !== ALICE);

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'none' });
    expect(answer.context.conversation.state).toBe('shown');
  });

  it('asks about the membership of the writer in the report’s own workspace', async () => {
    // Bob is a member of WS_B only; r1 is Alice's in WS_A. Only Alice's row counts.
    state.reports[0] = report('r1', { conversationId: null });
    state.memberships = [
      { orgId: WS_B, userId: ALICE },
      { orgId: WS_A, userId: BOB },
    ];

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'writer_left',
    });
  });

  it('refuses nothing_left when the review is gone and there was no conversation', async () => {
    state.reports[0] = report('r1', { assessmentId: null, conversationId: null });

    expect(await reportContext('r1', { requireGrant: true })).toEqual({
      state: 'refused',
      reason: 'nothing_left',
    });
  });

  it('shows the conversation with the review unavailable when the review is gone', async () => {
    state.reports[0] = report('r1', { assessmentId: null });

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'unavailable' });
    expect(answer.context.conversation.state).toBe('shown');
  });

  it('reads a review the workspace no longer returns as unavailable', async () => {
    state.assessments.find((a) => a.id === 'as-r1')!.readable = false;

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'unavailable' });
  });

  it('with no grant required, shows it before the writer agrees', async () => {
    state.reports[0] = report('r1', { contextAccess: false, contextAccessChangedAt: null });

    const answer = await reportContext('r1', { requireGrant: false, forUserId: ALICE });

    expect(answer.state).toBe('shown');
  });

  it('with no grant required, still refuses a writer who has left', async () => {
    state.reports[0] = report('r1', {
      contextAccess: false,
      contextAccessChangedAt: null,
      conversationId: null,
    });
    state.memberships = [];

    expect(await reportContext('r1', { requireGrant: false, forUserId: ALICE })).toEqual({
      state: 'refused',
      reason: 'writer_left',
    });
  });

  it('with forUserId, reads another writer’s report as not found', async () => {
    await expect(reportContext('r2', { requireGrant: false, forUserId: ALICE })).rejects.toThrow(
      NotFoundError
    );
    expect(state.wheres.report).toEqual([{ id: 'r2', userId: ALICE }]);
    expect(state.readAssessmentIds).toEqual([]);
  });

  it('without forUserId, looks the report up by its id alone', async () => {
    await reportContext('r2', { requireGrant: true });

    expect(state.wheres.report).toEqual([{ id: 'r2' }]);
  });

  it('is not found for a report that does not exist', async () => {
    await expect(reportContext('nope', { requireGrant: true })).rejects.toThrow(NotFoundError);
  });

  it('leaves tool and system messages and an empty assistant message out of the turns', async () => {
    state.messages = [
      message('a', 'conv-r1', 'system', 'SYSTEM PROMPT', 0),
      message('b', 'conv-r1', 'user', 'First thing I said', 1),
      message('c', 'conv-r1', 'assistant', '', 2),
      message('d', 'conv-r1', 'tool', 'TOOL RESULT', 3),
      message('e', 'conv-r1', 'assistant', '   ', 4),
      message('f', 'conv-r1', 'assistant', 'A real reply', 5),
    ];

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.conversation).toEqual({
      state: 'shown',
      turns: [
        { from: 'writer', text: 'First thing I said', at: at(1).toISOString() },
        { from: 'listener', text: 'A real reply', at: at(5).toISOString() },
      ],
    });
    expect(JSON.stringify(answer)).not.toContain('SYSTEM PROMPT');
    expect(JSON.stringify(answer)).not.toContain('TOOL RESULT');
  });

  it('reads a conversation with nothing said in it as unavailable', async () => {
    state.messages = [message('a', 'conv-r1', 'assistant', '', 1)];

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.conversation).toEqual({ state: 'unavailable' });
  });

  it('shows a rewrite report’s rewrite as unavailable when it is not in the review and workspace', async () => {
    state.reports[2] = report('r3', { kind: 'REWRITE', rewriteId: 'rw-other' });
    // rw-other belongs to as-r1, not r3's review.

    const answer = await reportContext('r3', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.rewrite).toEqual({ state: 'unavailable' });
  });
});

describe('what the review carries', () => {
  it('is the share link’s fields only: no model, cost, project, source, context or judge-run cost', async () => {
    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown' || answer.context.review.state !== 'shown') {
      throw new Error('expected a shown review');
    }
    const { review } = answer.context;
    const stored = state.assessments.find((a) => a.id === 'as-r1');
    const expected: unknown = JSON.parse(JSON.stringify(shareableAssessment(stored as never)));
    expect(review.assessment).toEqual(expected);
    expect(Object.keys(review).sort()).toEqual(['assessment', 'state']);
    const keys = Object.keys(review.assessment as object);
    for (const leaked of ['costUsd', 'projectId', 'project', 'source', 'context', 'id', 'model']) {
      expect(keys).not.toContain(leaked);
    }
    const runs = (review.assessment as { judgeRuns: Record<string, unknown>[] }).judgeRuns;
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(Object.keys(run).sort()).toEqual(['judge', 'model', 'status']);
    const wire = JSON.stringify(answer);
    expect(wire).not.toContain('s3cret');
    expect(wire).not.toContain('9.99');
    expect(wire).not.toContain('proj-secret');
    expect(loadModelDocument).not.toHaveBeenCalled();
  });

  it('is not_ready, with nothing of the review, for one still running', async () => {
    const row = state.assessments.find((a) => a.id === 'as-r1')!;
    row.status = 'running';
    row.completedAt = null;

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.review).toEqual({ state: 'not_ready' });
    expect(JSON.stringify(answer.context.review)).not.toContain('Review as-r1');
  });

  it('shows a not_ready review on its own as something to show', async () => {
    const row = state.assessments.find((a) => a.id === 'as-r1')!;
    row.status = 'running';
    row.completedAt = null;
    state.reports[0] = report('r1', { conversationId: null });

    const answer = await reportContext('r1', { requireGrant: true });

    expect(answer.state).toBe('shown');
  });
});

describe('hasAnythingShown', () => {
  it('is false when every part is none or unavailable, true when any is shown', () => {
    const empty = {
      about: { kind: 'bug' as const, section: null, item: null },
      review: { state: 'none' as const },
      rewrite: { state: 'unavailable' as const },
      conversation: { state: 'unavailable' as const },
    };
    expect(hasAnythingShown(empty)).toBe(false);
    expect(
      hasAnythingShown({
        ...empty,
        conversation: {
          state: 'shown',
          turns: [{ from: 'writer', text: 'x', at: SENT.toISOString() }],
        },
      })
    ).toBe(true);
  });
});

describe('previewContext', () => {
  it('takes what a conversation is about from the conversation, not the query', async () => {
    state.conversations = [
      {
        id: 'conv-r1',
        userId: ALICE,
        about: { kind: 'review', assessmentId: 'as-r1', section: 'verdict' },
      },
      { id: 'conv-r3', userId: ALICE, about: { kind: 'bug' } },
    ];

    // The query could carry only the conversation's id, nothing else.
    const answer = await previewContext(ALICE, { conversationId: 'conv-r1' });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.about).toEqual({ kind: 'review', section: 'verdict', item: null });
    expect(answer.context.review).toMatchObject({
      state: 'shown',
      assessment: { title: 'Review as-r1' },
    });
    expect(state.readAssessmentIds).toEqual(['as-r1']);
    expect(answer.context.conversation).toMatchObject({ state: 'shown' });
    expect(JSON.stringify(answer.context.conversation)).toContain('Alice r1 said this');
    expect(JSON.stringify(answer.context.conversation)).not.toContain('Alice r3');
  });

  it('is not found for another writer’s conversation', async () => {
    state.conversations = [
      { id: 'conv-r2', userId: BOB, about: { kind: 'bug' } },
      { id: 'conv-r1', userId: ALICE, about: { kind: 'bug' } },
    ];

    await expect(previewContext(ALICE, { conversationId: 'conv-r2' })).rejects.toThrow(
      NotFoundError
    );
    expect(state.wheres.message).toEqual([]);
  });

  it('is not found when the listener is not there', async () => {
    state.listener = null;
    state.conversations = [{ id: 'conv-r1', userId: ALICE, about: { kind: 'bug' } }];

    await expect(previewContext(ALICE, { conversationId: 'conv-r1' })).rejects.toThrow(
      NotFoundError
    );
  });

  it('is not found for a review that is not in the workspace being acted in', async () => {
    // as-r2 is WS_B's; the writer is acting in WS_A.
    await expect(previewContext(ALICE, { kind: 'review', assessmentId: 'as-r2' })).rejects.toThrow(
      NotFoundError
    );
    expect(state.readAssessmentIds).toEqual([]);
  });

  it('is not found for a conversation whose review is in another workspace', async () => {
    state.conversations = [
      { id: 'conv-r1', userId: ALICE, about: { kind: 'review', assessmentId: 'as-r2' } },
    ];

    await expect(previewContext(ALICE, { conversationId: 'conv-r1' })).rejects.toThrow(
      NotFoundError
    );
    expect(state.readAssessmentIds).toEqual([]);
  });

  it('is not found for a rewrite that is not of the review', async () => {
    await expect(
      previewContext(ALICE, {
        kind: 'rewrite',
        assessmentId: 'as-r3',
        rewriteId: 'rw-other',
      })
    ).rejects.toThrow(NotFoundError);
  });

  it('shows a note about a review, as written, with no conversation', async () => {
    const answer = await previewContext(ALICE, {
      kind: 'rewrite',
      assessmentId: 'as-r3',
      rewriteId: 'rw-r3',
      section: 'verdict',
      item: 'v-1',
    });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.about).toEqual({ kind: 'rewrite', section: 'verdict', item: 'v-1' });
    expect(answer.context.review).toMatchObject({
      state: 'shown',
      assessment: { title: 'Review as-r3' },
    });
    expect(answer.context.rewrite).toMatchObject({ state: 'shown', draft: 'Rewritten r3' });
    expect(answer.context.conversation).toEqual({ state: 'none' });
  });

  it('drops a rewrite id from a note that is not about a rewrite', async () => {
    const answer = await previewContext(ALICE, {
      kind: 'review',
      assessmentId: 'as-r3',
      rewriteId: 'rw-r3',
    });

    expect(answer.state).toBe('shown');
    if (answer.state !== 'shown') return;
    expect(answer.context.rewrite).toEqual({ state: 'none' });
  });

  it('refuses a note about nothing as nothing_left', async () => {
    expect(await previewContext(ALICE, { kind: 'bug' })).toEqual({
      state: 'refused',
      reason: 'nothing_left',
    });
  });
});
