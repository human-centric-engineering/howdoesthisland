/**
 * Tests: the feedback conversation's routes (t-116).
 *
 * POST /api/v1/feedback/conversation · POST /api/v1/feedback/conversation/{id}/report
 *
 * Real: the guard (session, org entry at `multi`), the validation, the tenant
 * scopes, the conversation service and `createFeedback`. Replaced: Prisma, by
 * a small stateful fake that honours `where` over two writers' conversations
 * with two agents; and `streamChat`, by a stubbed provider: a generator that
 * records the tenant context it runs in and writes a cost row there, as the
 * handler does, then yields the events a turn would.
 *
 * @see app/api/v1/feedback/conversation/
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockEnv = vi.hoisted(() => ({
  NODE_ENV: 'test' as const,
  TENANCY_MODE: 'multi',
  NEXT_PUBLIC_APP_URL: 'http://app.test',
  BETTER_AUTH_URL: 'http://app.test',
}));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  membership: vi.fn(),
  userLimit: vi.fn(),
  agentLimit: vi.fn(),
}));
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));
vi.mock('@/lib/security/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/security/rate-limit')>()),
  consumerChatLimiter: { check: mocks.userLimit },
  agentChatLimiter: { check: mocks.agentLimit },
}));

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  agents: [] as Row[],
  conversations: [] as Row[],
  messages: [] as Row[],
  reports: [] as Row[],
  assessments: [] as Row[],
  rewrites: [] as Row[],
  costLogs: [] as Row[],
  /** Writers whose erasure has been asked for. */
  erasing: new Set<string>(),
  nextId: 1,
}));

vi.mock('@/lib/db/client', () => {
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([key, cond]) => row[key] === cond);
  const table = (rows: () => Row[]) => ({
    findFirst: vi.fn(
      async ({ where }: { where: Row }) => rows().find((r) => matches(r, where)) ?? null
    ),
  });
  const client: Record<string, unknown> = {
    assessment: table(() => db.assessments),
    rewrite: table(() => db.rewrites),
    aiAgent: table(() => db.agents),
    aiConversation: {
      findFirst: vi.fn(async ({ where }: { where: Row }) => {
        const row = db.conversations.find((r) => matches(r, where));
        if (!row) return null;
        const writerTurns = db.messages.filter(
          (m) => m.conversationId === row.id && m.role === 'user'
        ).length;
        return { ...row, _count: { messages: writerTurns } };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const hit = db.conversations.filter((r) => matches(r, where));
        for (const r of hit) Object.assign(r, data);
        return { count: hit.length };
      }),
    },
    aiMessage: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { conversationId: string; conversation: { userId: string } };
        }) => {
          const owner = db.conversations.find((c) => c.id === where.conversationId);
          if (owner?.userId !== where.conversation.userId) return null;
          return (
            db.messages.find(
              (m) => m.conversationId === where.conversationId && m.role === 'user'
            ) ?? null
          );
        }
      ),
    },
    feedbackReport: {
      findFirst: vi.fn(
        async ({ where }: { where: Row }) => db.reports.find((r) => matches(r, where)) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (
          data.conversationId &&
          db.reports.some((r) => r.conversationId === data.conversationId)
        ) {
          const { Prisma } = await import('@prisma/client');
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
          });
        }
        const now = new Date(Date.UTC(2026, 10, 29, 12, 0, db.nextId));
        const row = {
          id: `fb-${db.nextId++}`,
          status: 'NEW',
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        db.reports.push(row);
        return row;
      }),
    },
    orgMembership: { findUnique: mocks.membership, findMany: vi.fn(async () => []) },
    orgSupportGrant: { findFirst: vi.fn(async () => null) },
    aiApiKey: { findFirst: vi.fn(async () => null), update: vi.fn(async () => ({})) },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        erasureRequestedAt: db.erasing.has(where.id) ? new Date() : null,
      })),
    },
    org: { findUnique: vi.fn(async () => null) },
    $executeRaw: vi.fn(async () => 1),
  };
  client.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(client));
  return { prisma: client };
});
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('@/lib/logging', () => ({ logger: log }));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => log) }));

/** What the stubbed provider answers a turn with. */
const turn = vi.hoisted(() => ({
  events: [] as Array<Record<string, unknown>>,
  calls: [] as Array<{ request: Record<string, unknown>; ranIn: string | null }>,
}));
vi.mock('@/lib/orchestration/chat', () => ({
  streamChat: vi.fn((request: Record<string, unknown>) => {
    const call = { request, ranIn: null as string | null };
    turn.calls.push(call);
    return (async function* () {
      const { getTenantContext } = await import('@/lib/tenancy/context');
      call.ranIn = getTenantContext()?.orgId ?? null;
      // As the handler does: the conversation and its cost row, in the org it runs in.
      const conversationId =
        (request.conversationId as string | undefined) ?? `conv-${db.nextId++}`;
      if (!request.conversationId) {
        db.conversations.push({
          id: conversationId,
          userId: request.userId,
          agentId: 'agent-listener',
          isActive: true,
          contextType: request.contextType,
          contextId: request.contextId,
          orgId: call.ranIn,
        });
      }
      db.messages.push({ conversationId, role: 'user', content: request.message });
      db.costLogs.push({ conversationId, orgId: getTenantContext()?.orgId ?? null });
      yield { type: 'start', conversationId };
      for (const event of turn.events) yield event;
    })();
  }),
}));
import { POST as postTurn } from '@/app/api/v1/feedback/conversation/route';
import { POST as postReport } from '@/app/api/v1/feedback/conversation/[id]/report/route';
import { createMockAuthSession } from '@/tests/helpers/auth';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';
import { FEEDBACK_DRAFT_CONTEXT, FEEDBACK_LISTENER_SLUG } from '@/lib/app/feedback/listener';
import { FEEDBACK_TURN_CAP, feedbackReportSchema } from '@/lib/app/feedback/wire';

const WS_A = 'org-a';
const ALICE = 'cmuser0000000000000alice1';
const BOB = 'cmuser00000000000000bob01';

function signedIn(userId: string, orgId: string) {
  const base = createMockAuthSession();
  mocks.getSession.mockResolvedValue({
    session: { ...base.session, userId, activeOrgId: orgId },
    user: { ...base.user, id: userId },
  });
}

const BASE = 'http://localhost/api/v1/feedback/conversation';
const send = (body: unknown) =>
  postTurn(
    new NextRequest(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
const confirm = (id: string, body: unknown) =>
  postReport(
    new NextRequest(`${BASE}/${id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );

/** The SSE body, as `type`s in order. */
async function eventTypes(res: Response): Promise<string[]> {
  const text = await res.text();
  return [...text.matchAll(/^event: (\S+)$/gm)].map((m) => m[1]);
}

const errorCode = async (res: Response) =>
  ((await res.json()) as { error?: { code: string } }).error?.code;

const DRAFT = {
  kind: 'review',
  message: 'The verdict misses that my reader is a regulator.',
  assessmentId: 'as-a',
  section: 'verdict',
};

/** Start a conversation and answer its id. */
async function started(draft: Record<string, unknown> = DRAFT): Promise<string> {
  const res = await send({ draft });
  expect(res.status).toBe(200);
  await res.text();
  return db.conversations[db.conversations.length - 1].id as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.nextId = 1;
  db.agents = [
    {
      id: 'agent-listener',
      slug: FEEDBACK_LISTENER_SLUG,
      isActive: true,
      isSystem: true,
      rateLimitRpm: null,
    },
    {
      id: 'agent-other',
      slug: 'some-other-agent',
      isActive: true,
      isSystem: false,
      rateLimitRpm: null,
    },
  ];
  db.conversations = [];
  db.messages = [];
  db.reports = [];
  db.costLogs = [];
  db.erasing.clear();
  db.assessments = [
    { id: 'as-a', orgId: WS_A },
    { id: 'as-b', orgId: 'org-b' },
  ];
  db.rewrites = [{ id: 'rw-a', assessmentId: 'as-a', orgId: WS_A }];
  turn.events = [{ type: 'content', delta: 'What did you expect it to say?' }, { type: 'done' }];
  turn.calls = [];
  mocks.membership.mockImplementation(async () => ({ role: 'MEMBER', org: { status: 'ACTIVE' } }));
  mocks.userLimit.mockReturnValue({ success: true, limit: 20, remaining: 19, reset: 0 });
  mocks.agentLimit.mockReturnValue({ success: true, limit: 20, remaining: 19, reset: 0 });
  signedIn(ALICE, WS_A);
});

describe('POST /api/v1/feedback/conversation', () => {
  it('runs the turn as the install org: the conversation and its cost row land there, not on the workspace', async () => {
    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(await eventTypes(res)).toEqual(['start', 'content', 'done']);
    expect(turn.calls).toHaveLength(1);
    expect(turn.calls[0].ranIn).toBe(INSTALL_ORG_ID);
    expect(db.conversations[0].orgId).toBe(INSTALL_ORG_ID);
    expect(db.costLogs).toEqual([
      { conversationId: db.conversations[0].id, orgId: INSTALL_ORG_ID },
    ]);
    expect(db.costLogs.some((c) => c.orgId === WS_A)).toBe(false);
  });

  it('pins the listener, and starts from the note with what it is about as the context', async () => {
    await started();

    expect(turn.calls[0].request).toMatchObject({
      agentSlug: FEEDBACK_LISTENER_SLUG,
      userId: ALICE,
      message: DRAFT.message,
      contextType: FEEDBACK_DRAFT_CONTEXT,
      contextId: JSON.stringify({ kind: 'review', assessmentId: 'as-a', section: 'verdict' }),
    });
    expect(turn.calls[0].request).not.toHaveProperty('conversationId');
  });

  it.each([
    ['an agent', { draft: DRAFT, agentSlug: 'some-other-agent' }],
    ['an org', { draft: DRAFT, orgId: WS_A }],
    ['a context', { conversationId: 'conv-x', message: 'Hi', contextId: '{"kind":"bug"}' }],
  ])('refuses a request that tries to choose %s', async (_what, body) => {
    const res = await send(body);

    expect(res.status).toBe(400);
    expect(turn.calls).toHaveLength(0);
  });

  it('takes a later turn with the conversation’s own context, not one the request could carry', async () => {
    const id = await started();
    db.conversations[0].contextId = JSON.stringify({ kind: 'bug' });

    const res = await send({ conversationId: id, message: 'A regulator, not a buyer.' });
    await res.text();

    expect(res.status).toBe(200);
    expect(turn.calls[1].request).toMatchObject({
      agentSlug: FEEDBACK_LISTENER_SLUG,
      conversationId: id,
      message: 'A regulator, not a buyer.',
      contextType: FEEDBACK_DRAFT_CONTEXT,
      contextId: JSON.stringify({ kind: 'bug' }),
    });
    expect(turn.calls[1].ranIn).toBe(INSTALL_ORG_ID);
  });

  it('reads another writer’s conversation, or another agent’s, as not found', async () => {
    const id = await started();
    db.conversations.push({
      ...db.conversations[0],
      id: 'conv-other-agent',
      agentId: 'agent-other',
    });

    signedIn(BOB, WS_A);
    expect((await send({ conversationId: id, message: 'Mine now?' })).status).toBe(404);
    signedIn(ALICE, WS_A);
    expect((await send({ conversationId: 'conv-other-agent', message: 'Hi' })).status).toBe(404);
    expect(turn.calls).toHaveLength(1);
  });

  it('stores the report even when archiving its conversation fails, and says so in the log', async () => {
    const id = await started();
    const { prisma } = await import('@/lib/db/client');
    vi.mocked(prisma.aiConversation.updateMany).mockRejectedValueOnce(new Error('db blip'));

    const res = await confirm(id, { summary: 'Done anyway.' });

    expect(res.status).toBe(201);
    expect(db.reports).toHaveLength(1);
    expect(log.warn).toHaveBeenCalledWith('Could not archive a reported feedback conversation', {
      conversationId: id,
      error: 'db blip',
    });
  });

  it('refuses a turn on a conversation that made its report, even if its archive failed', async () => {
    const id = await started();
    expect((await confirm(id, { summary: 'Done.' })).status).toBe(201);
    db.conversations[0].isActive = true;

    const more = await send({ conversationId: id, message: 'One more thing.' });

    expect(more.status).toBe(409);
    expect(await errorCode(more)).toBe('FEEDBACK_ALREADY_SENT');
    expect(turn.calls).toHaveLength(1);
  });

  it('archives the writer’s earlier open conversations when a new one starts, and only theirs', async () => {
    const first = await started();
    signedIn(BOB, WS_A);
    await started();
    signedIn(ALICE, WS_A);

    const second = await started();

    const open = db.conversations.filter((c) => c.isActive).map((c) => c.id);
    expect(open).toHaveLength(2);
    expect(open).toContain(second);
    expect(open).not.toContain(first);
    // An archived one takes no turns, but its summary can still be confirmed.
    expect((await send({ conversationId: first, message: 'Back here?' })).status).toBe(404);
    expect((await confirm(first, { summary: 'From the first.' })).status).toBe(201);
  });

  it('refuses a review that is not in the writer’s workspace before the listener is asked', async () => {
    const res = await send({ draft: { ...DRAFT, assessmentId: 'as-b' } });

    expect(res.status).toBe(404);
    expect(turn.calls).toHaveLength(0);
  });

  it(`stops at ${FEEDBACK_TURN_CAP} turns of the writer’s, the note included, with a code the dialog falls back on`, async () => {
    const id = await started();
    for (let i = 1; i < FEEDBACK_TURN_CAP; i++) {
      const res = await send({ conversationId: id, message: `Turn ${i + 1}.` });
      expect(res.status).toBe(200);
      await res.text();
    }

    const res = await send({ conversationId: id, message: 'One more.' });

    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe('FEEDBACK_TURN_CAP');
    expect(turn.calls).toHaveLength(FEEDBACK_TURN_CAP);
  });

  it('passes the listener’s budget refusal through as the stream’s error, which the dialog falls back on', async () => {
    turn.events = [{ type: 'error', code: 'budget_exceeded', message: 'Over budget.' }];

    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(200);
    expect(await eventTypes(res)).toEqual(['start', 'error']);
  });

  it('refuses a writer whose erasure has been asked for, before anything runs', async () => {
    db.erasing.add(ALICE);

    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('ACCOUNT_BEING_DELETED');
    expect(turn.calls).toHaveLength(0);
  });

  it('applies the per-user chat limit, keyed on the writer, before anything runs', async () => {
    mocks.userLimit.mockReturnValue({
      success: false,
      limit: 20,
      remaining: 0,
      reset: Date.now() + 60_000,
    });

    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(429);
    expect(mocks.userLimit).toHaveBeenCalledWith(ALICE);
    expect(turn.calls).toHaveLength(0);
  });

  it('applies the listener’s own rate, keyed on it and the writer', async () => {
    mocks.agentLimit.mockReturnValue({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60_000,
    });

    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(429);
    expect(mocks.agentLimit).toHaveBeenCalledWith(`agent-listener:${ALICE}`, null);
    expect(turn.calls).toHaveLength(0);
  });

  it('answers 503 while the listener is not there, so the dialog sends the note as written', async () => {
    db.agents = db.agents.filter((a) => a.slug !== FEEDBACK_LISTENER_SLUG);

    const res = await send({ draft: DRAFT });

    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe('FEEDBACK_LISTENER_UNAVAILABLE');
  });

  it('logs that a turn happened, never what was said', async () => {
    await started();

    const logged = JSON.stringify(log.info.mock.calls);
    expect(logged).toContain('Feedback conversation turn');
    expect(logged).not.toContain('regulator');
  });
});

describe('POST /api/v1/feedback/conversation/{id}/report', () => {
  it('makes no report while the writer has not confirmed, even once a summary is proposed', async () => {
    turn.events = [
      {
        type: 'capability_result',
        capabilitySlug: 'propose_feedback_summary',
        result: { success: true, data: { summary: 'The verdict should allow for a regulator.' } },
      },
      { type: 'done' },
    ];

    await started();

    expect(db.reports).toEqual([]);
  });

  it('stores one report from the conversation, with the confirmed summary and the conversation linked', async () => {
    const id = await started();

    const res = await confirm(id, { summary: 'My reader is a regulator.', contextAccess: true });

    expect(res.status).toBe(201);
    const report = feedbackReportSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(report).toMatchObject({
      kind: 'review',
      message: DRAFT.message,
      summary: 'My reader is a regulator.',
      assessmentId: 'as-a',
      section: 'verdict',
      workspaceId: WS_A,
      contextAccess: true,
    });
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0]).toMatchObject({ userId: ALICE, conversationId: id });
  });

  it('refuses a second report from the same conversation', async () => {
    const id = await started();
    expect((await confirm(id, { summary: 'Once.' })).status).toBe(201);

    const again = await confirm(id, { summary: 'Twice.' });

    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe('FEEDBACK_ALREADY_SENT');
    expect(db.reports).toHaveLength(1);
  });

  it('reads another writer’s conversation as not found, and stores nothing', async () => {
    const id = await started();
    signedIn(BOB, WS_A);

    const res = await confirm(id, { summary: 'Not mine.' });

    expect(res.status).toBe(404);
    expect(db.reports).toEqual([]);
  });

  it('lets a note about no review be shared, since its conversation always can be', async () => {
    const id = await started({ kind: 'request', message: 'Let me export to Word.' });

    const res = await confirm(id, { summary: 'Export to Word.', contextAccess: true });

    expect(res.status).toBe(201);
    const report = feedbackReportSchema.parse(((await res.json()) as { data: unknown }).data);
    expect(report).toMatchObject({ kind: 'request', assessmentId: null, contextAccess: true });
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0]).toMatchObject({
      userId: ALICE,
      conversationId: id,
      assessmentId: null,
      contextAccess: true,
    });
    expect(db.reports[0].contextAccessChangedAt).not.toBeNull();
  });

  it('refuses a review the writer is no longer acting in the workspace of', async () => {
    const id = await started();
    signedIn(ALICE, 'org-b');

    const res = await confirm(id, { summary: 'From elsewhere.' });

    expect(res.status).toBe(404);
    expect(db.reports).toEqual([]);
  });

  it('reads a conversation as not found while the listener is not there at all', async () => {
    const id = await started();
    db.agents = db.agents.filter((a) => a.slug !== FEEDBACK_LISTENER_SLUG);

    expect((await confirm(id, { summary: 'No listener.' })).status).toBe(404);
    expect(db.reports).toEqual([]);
  });

  it('keeps a proposed summary confirmable after the listener is switched off', async () => {
    const id = await started();
    db.agents[0].isActive = false;

    expect((await confirm(id, { summary: 'Still mine to send.' })).status).toBe(201);
    expect(db.reports).toHaveLength(1);
  });

  it('archives the conversation once its report is stored, so it takes no more turns', async () => {
    const id = await started();
    expect((await confirm(id, { summary: 'Done.' })).status).toBe(201);

    expect(db.conversations[0].isActive).toBe(false);
    const more = await send({ conversationId: id, message: 'One more thing.' });
    expect(more.status).toBe(404);
    expect(turn.calls).toHaveLength(1);
  });

  it('reads a conversation with no note of the writer’s as not found', async () => {
    const id = await started();
    db.messages = db.messages.filter((m) => m.conversationId !== id);

    expect((await confirm(id, { summary: 'No note.' })).status).toBe(404);
    expect(db.reports).toEqual([]);
  });

  it('refuses an empty summary', async () => {
    const id = await started();

    expect((await confirm(id, { summary: '   ' })).status).toBe(400);
    expect(db.reports).toEqual([]);
  });
});
