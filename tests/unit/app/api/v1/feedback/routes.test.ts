/**
 * Tests: a writer's feedback routes (t-114).
 *
 * POST/GET /api/v1/feedback · PATCH /api/v1/feedback/{id}
 *
 * Real: the guard (session, API key, org entry at `multi`), the validation,
 * the per-writer cap and the service. Replaced: Prisma, by a small stateful
 * fake of `feedbackReport`, `assessment` and `rewrite` that honours `where`
 * (B9: scoping is evaluated over a population of two writers' reports and
 * two workspaces' reviews, not echoed back by a mock).
 *
 * @see app/api/v1/feedback/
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
  apiKey: vi.fn(),
}));
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  reports: [] as Row[],
  assessments: [] as Row[],
  rewrites: [] as Row[],
  /** Writers whose erasure has been asked for. */
  erasing: new Set<string>(),
  /** A review deleted between the service's check and its insert. */
  deletedMidWrite: null as string | null,
  /** The erasure lock each write took, in order. */
  locks: [] as string[],
  nextId: 1,
}));

vi.mock('@/lib/db/client', () => {
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([key, cond]) =>
      cond !== null && typeof cond === 'object' && 'not' in cond
        ? row[key] !== cond.not
        : row[key] === cond
    );
  const table = (rows: () => Row[]) => ({
    findFirst: vi.fn(
      async ({ where }: { where: Row }) => rows().find((r) => matches(r, where)) ?? null
    ),
    findMany: vi.fn(async ({ where, take }: { where: Row; take?: number }) =>
      [...rows()]
        .filter((r) => matches(r, where))
        .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
        .slice(0, take)
    ),
  });
  const client: Record<string, unknown> = {
    assessment: table(() => db.assessments),
    rewrite: table(() => db.rewrites),
    feedbackReport: {
      ...table(() => db.reports),
      create: vi.fn(async ({ data }: { data: Row }) => {
        // As Postgres would: the review was deleted after the service read it.
        if (db.deletedMidWrite !== null && data.assessmentId === db.deletedMidWrite) {
          const { Prisma } = await import('@prisma/client');
          throw new Prisma.PrismaClientKnownRequestError('Foreign key constraint violated', {
            code: 'P2003',
            clientVersion: 'test',
          });
        }
        const now = new Date(Date.UTC(2026, 10, 29, 12, 0, db.nextId));
        const row = {
          id: `fb-${db.nextId++}`,
          summary: null,
          conversationId: null,
          status: 'NEW',
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        db.reports.push(row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const hit = db.reports.filter((r) => matches(r, where));
        for (const r of hit) Object.assign(r, data);
        return { count: hit.length };
      }),
    },
    orgMembership: { findUnique: mocks.membership, findMany: vi.fn(async () => []) },
    orgSupportGrant: { findFirst: vi.fn(async () => null) },
    aiApiKey: { findFirst: mocks.apiKey, update: vi.fn(async () => ({})) },
    // Every writer exists; the ones being erased say so.
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        erasureRequestedAt: db.erasing.has(where.id) ? new Date() : null,
      })),
    },
    org: { findUnique: vi.fn(async () => null) },
    $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      db.locks.push(`${strings.join('?')} ${values.join(',')}`);
      return 1;
    }),
  };
  client.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(client));
  return { prisma: client };
});
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('@/lib/logging', () => ({ logger: log }));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => log) }));

import { GET as list, POST as create } from '@/app/api/v1/feedback/route';
import { PATCH as patch } from '@/app/api/v1/feedback/[id]/route';
import { createMockAuthSession } from '@/tests/helpers/auth';
import { APP_ROUTES } from '@/lib/app/api/registry';
import { FEEDBACK_REPORTS_PER_HOUR } from '@/lib/app/feedback/limiter';
import { feedbackReportSchema } from '@/lib/app/feedback/wire';
import { prisma } from '@/lib/db/client';

const WS_A = 'org-a';
const WS_B = 'org-b';
const ALICE = 'cmuser0000000000000alice1';
const BOB = 'cmuser00000000000000bob01';

function signedIn(userId: string, orgId: string) {
  const base = createMockAuthSession();
  mocks.getSession.mockResolvedValue({
    session: { ...base.session, userId, activeOrgId: orgId },
    user: { ...base.user, id: userId },
  });
}

function withKey() {
  mocks.getSession.mockResolvedValue(null);
  mocks.apiKey.mockResolvedValue({
    id: 'cmkey000000000000000key1',
    userId: ALICE,
    scopes: ['assess', 'reports', 'projects'],
    rateLimitRpm: null,
    expiresAt: null,
    createdAt: new Date(),
    orgId: WS_A,
    user: {
      id: ALICE,
      name: 'Alice',
      email: 'alice@example.com',
      emailVerified: true,
      image: null,
      role: 'USER',
      accountType: 'HUMAN',
      erasureRequestedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
}
const KEY_HEADERS = { authorization: 'Bearer sk_deadbeefdeadbeefdeadbeefdeadbeef' };

const BASE = 'http://localhost/api/v1/feedback';
const post = (body: unknown, headers: Record<string, string> = {}) =>
  create(
    new NextRequest(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  );
const getList = (headers: Record<string, string> = {}) => list(new NextRequest(BASE, { headers }));
const send = (id: string, body: unknown) =>
  patch(
    new NextRequest(`${BASE}/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );

interface Envelope {
  success: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}
const json = async (res: Response) => (await res.json()) as Envelope;

const report = (id: string, over: Row): Row => ({
  id,
  userId: ALICE,
  workspaceId: WS_A,
  kind: 'REVIEW',
  assessmentId: 'as-a',
  rewriteId: null,
  section: 'recommendations',
  item: 'rec-2',
  message: `Message ${id}.`,
  summary: null,
  conversationId: null,
  contextAccess: false,
  contextAccessChangedAt: null,
  status: 'NEW',
  createdAt: new Date(Date.UTC(2026, 10, 1)),
  updatedAt: new Date(Date.UTC(2026, 10, 1)),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.nextId = 1;
  db.erasing.clear();
  db.deletedMidWrite = null;
  db.locks.length = 0;
  db.assessments = [
    { id: 'as-a', orgId: WS_A },
    { id: 'as-b', orgId: WS_B },
  ];
  db.rewrites = [
    { id: 'rw-a', assessmentId: 'as-a', orgId: WS_A },
    { id: 'rw-other', assessmentId: 'as-other', orgId: WS_A },
  ];
  db.reports = [
    report('alice-old', {}),
    report('alice-request', {
      workspaceId: WS_B,
      kind: 'REQUEST',
      assessmentId: null,
      section: null,
      item: null,
      createdAt: new Date(Date.UTC(2026, 10, 2)),
    }),
    report('bob-1', { userId: BOB, createdAt: new Date(Date.UTC(2026, 10, 3)) }),
  ];
  mocks.membership.mockImplementation(async () => ({ role: 'MEMBER', org: { status: 'ACTIVE' } }));
  signedIn(ALICE, WS_A);
});

describe('POST /api/v1/feedback', () => {
  it('stores a reaction on a section of a review, from the workspace the writer is in', async () => {
    const res = await post({
      kind: 'review',
      message: 'This recommendation misreads my reader.',
      assessmentId: 'as-a',
      section: 'recommendations',
      item: 'rec-3',
    });

    expect(res.status).toBe(201);
    const sent = feedbackReportSchema.parse((await json(res)).data);
    expect(sent).toMatchObject({
      kind: 'review',
      assessmentId: 'as-a',
      section: 'recommendations',
      item: 'rec-3',
      contextAccess: false,
      contextAccessChangedAt: null,
      status: 'new',
    });
    const stored = db.reports.find((r) => r.id === sent.id);
    expect(stored).toMatchObject({ userId: ALICE, workspaceId: WS_A, kind: 'REVIEW' });
  });

  it('takes the writer’s erasure lock, shared, before it writes', async () => {
    await post({ kind: 'bug', message: 'The PDF is blank.' });

    expect(db.locks).toHaveLength(1);
    expect(db.locks[0]).toContain('pg_advisory_xact_lock_shared');
  });

  it('refuses a writer whose erasure has been asked for, storing nothing', async () => {
    db.erasing.add(ALICE);

    const res = await post({ kind: 'bug', message: 'alice@example.com here' });

    expect(res.status).toBe(403);
    expect((await json(res)).error?.code).toBe('ACCOUNT_BEING_DELETED');
    expect(db.reports).toHaveLength(3);
  });

  it('takes a dimension’s key, whose framework id has underscores', async () => {
    const res = await post({
      kind: 'review',
      message: 'This hook is fine.',
      assessmentId: 'as-a',
      section: 'dimensions',
      item: 'dim-aud_hook',
    });

    expect(res.status).toBe(201);
  });

  it('stores review access only when the writer grants it, with when', async () => {
    const res = await post({
      kind: 'review',
      message: 'The score is too low.',
      assessmentId: 'as-a',
      contextAccess: true,
    });

    const sent = feedbackReportSchema.parse((await json(res)).data);
    expect(sent.contextAccess).toBe(true);
    expect(sent.contextAccessChangedAt).not.toBeNull();
  });

  it('stores a request with no review', async () => {
    const res = await post({ kind: 'request', message: 'Please review slide decks.' });

    expect(res.status).toBe(201);
    expect(feedbackReportSchema.parse((await json(res)).data)).toMatchObject({
      kind: 'request',
      assessmentId: null,
      section: null,
    });
  });

  it('stores a reaction on a rewrite of the review', async () => {
    const res = await post({
      kind: 'rewrite',
      message: 'It made us sound like a bank.',
      assessmentId: 'as-a',
      rewriteId: 'rw-a',
    });

    expect(res.status).toBe(201);
  });

  it('is 404, not 500, when the review is deleted while the report is written', async () => {
    db.deletedMidWrite = 'as-a';

    const res = await post({ kind: 'review', message: 'x', assessmentId: 'as-a' });

    expect(res.status).toBe(404);
  });

  it('is 404 for another workspace’s review, or a rewrite of a different review', async () => {
    const theirs = await post({ kind: 'review', message: 'x', assessmentId: 'as-b' });
    expect(theirs.status).toBe(404);

    const mismatched = await post({
      kind: 'rewrite',
      message: 'x',
      assessmentId: 'as-a',
      rewriteId: 'rw-other',
    });
    expect(mismatched.status).toBe(404);
    expect(db.reports).toHaveLength(3);
  });

  it('is 400 for a bad body, storing nothing', async () => {
    for (const body of [
      {},
      { kind: 'rant', message: 'x' },
      { kind: 'bug', message: '   ' },
      { kind: 'bug', message: 'x'.repeat(4001) },
      { kind: 'review', message: 'x', assessmentId: 'as-a', section: 'nowhere' },
      { kind: 'review', message: 'x', assessmentId: 'as-a', item: 'Rec 3!' },
      // A section, a rewrite or review access needs a review.
      { kind: 'review', message: 'x', section: 'verdict' },
      { kind: 'rewrite', message: 'x', rewriteId: 'rw-a' },
      { kind: 'bug', message: 'x', contextAccess: true },
      { kind: 'bug', message: 'x', other: 1 },
      // A review or rewrite report names what it is about, and only a rewrite one a rewrite.
      { kind: 'review', message: 'x' },
      { kind: 'rewrite', message: 'x', assessmentId: 'as-a' },
      { kind: 'bug', message: 'x', assessmentId: 'as-a', rewriteId: 'rw-a' },
    ]) {
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await json(res)).error?.code).toBe('VALIDATION_ERROR');
    }
    expect(db.reports).toHaveLength(3);
  });

  it('refuses an API key', async () => {
    withKey();
    const res = await post({ kind: 'bug', message: 'x' }, KEY_HEADERS);

    expect(res.status).toBe(403);
    expect(db.reports).toHaveLength(3);
  });

  it('caps how many reports one writer sends in an hour', async () => {
    // A writer of their own, so the cap's count is not shared with other tests.
    const carol = 'cmuser000000000000carol01';
    signedIn(carol, WS_A);
    for (let i = 0; i < FEEDBACK_REPORTS_PER_HOUR; i += 1) {
      expect((await post({ kind: 'bug', message: `Bug ${i}` })).status).toBe(201);
    }

    const over = await post({ kind: 'bug', message: 'One more' });
    expect(over.status).toBe(429);
    expect(db.reports.filter((r) => r.userId === carol)).toHaveLength(FEEDBACK_REPORTS_PER_HOUR);
  });

  it('never logs what the writer wrote', async () => {
    await post({ kind: 'bug', message: 'My secret launch plan' });

    expect(JSON.stringify(log.info.mock.calls)).not.toContain('secret launch');
  });
});

describe('GET /api/v1/feedback', () => {
  it('lists only the caller’s reports, newest first', async () => {
    const res = await getList();

    expect(res.status).toBe(200);
    const reports = feedbackReportSchema.array().parse((await json(res)).data);
    expect(reports.map((r) => r.id)).toEqual(['alice-request', 'alice-old']);
    // Each says where it was sent from, so the list can link to a review only there (t-115).
    expect(reports.map((r) => r.workspaceId)).toEqual([WS_B, WS_A]);
  });

  it('refuses an API key', async () => {
    withKey();
    expect((await getList(KEY_HEADERS)).status).toBe(403);
  });
});

describe('PATCH /api/v1/feedback/{id}', () => {
  it('grants review access, then withdraws it', async () => {
    const granted = feedbackReportSchema.parse(
      (await json(await send('alice-old', { contextAccess: true }))).data
    );
    expect(granted.contextAccess).toBe(true);
    expect(granted.contextAccessChangedAt).not.toBeNull();

    const withdrawn = await send('alice-old', { contextAccess: false });
    expect(withdrawn.status).toBe(200);
    expect(db.reports.find((r) => r.id === 'alice-old')).toMatchObject({ contextAccess: false });
  });

  it('refuses a grant from another workspace, and takes a withdrawal from anywhere', async () => {
    db.reports[0].contextAccess = true;
    signedIn(ALICE, WS_B);

    const withdrawn = await send('alice-old', { contextAccess: false });
    expect(withdrawn.status).toBe(200);

    const regrant = await send('alice-old', { contextAccess: true });
    expect(regrant.status).toBe(409);
    expect((await json(regrant)).error?.code).toBe('NOT_IN_REVIEW_WORKSPACE');
    expect(db.reports[0]).toMatchObject({ contextAccess: false });
  });

  it('changes nothing re-granting a standing grant, from another workspace too', async () => {
    db.reports[0].contextAccess = true;
    signedIn(ALICE, WS_B);

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(200);
    expect(feedbackReportSchema.parse((await json(res)).data).contextAccess).toBe(true);
  });

  it('is 409 granting access once the review is gone, and shows the access as off', async () => {
    db.reports[0].contextAccess = true;
    db.reports[0].assessmentId = null;

    const res = await send('alice-old', { contextAccess: true });
    expect(res.status).toBe(409);
    expect((await json(res)).error?.code).toBe('NOTHING_TO_SHARE');

    const listed = feedbackReportSchema.array().parse((await json(await getList())).data);
    expect(listed.find((r) => r.id === 'alice-old')?.contextAccess).toBe(false);
  });

  it('changes nothing, the date included, withdrawing a grant whose review is gone', async () => {
    db.reports[0].contextAccess = true;
    db.reports[0].assessmentId = null;

    const res = await send('alice-old', { contextAccess: false });

    expect(res.status).toBe(200);
    expect(db.reports[0].contextAccessChangedAt).toBeNull();
  });

  it('is 409 granting access on a review the workspace no longer has', async () => {
    db.assessments = db.assessments.filter((a) => a.id !== 'as-a');

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(409);
    expect((await json(res)).error?.code).toBe('NOTHING_TO_SHARE');
  });

  it('still grants the conversation when the review is gone but its id not yet cleared', async () => {
    db.assessments = db.assessments.filter((a) => a.id !== 'as-a');
    db.reports.find((r) => r.id === 'alice-old')!.conversationId = 'conv-2';

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(200);
    expect(db.reports.find((r) => r.id === 'alice-old')).toMatchObject({ contextAccess: true });
  });

  it('changes nothing, the date included, when it is already set', async () => {
    const res = await send('alice-old', { contextAccess: false });

    expect(res.status).toBe(200);
    expect(db.reports.find((r) => r.id === 'alice-old')?.contextAccessChangedAt).toBeNull();
  });

  it('grants a report with a conversation though its review is deleted mid-grant', async () => {
    const row = db.reports.find((r) => r.id === 'alice-old')!;
    row.conversationId = 'conv-3';
    // The review is deleted after the grant's check and before its write:
    // its foreign key sets the report's assessmentId to null.
    const update = vi.mocked(prisma.feedbackReport.updateMany);
    const write = update.getMockImplementation();
    if (!write) throw new Error('the fake has an updateMany');
    update.mockImplementationOnce((args: Parameters<typeof write>[0]) => {
      row.assessmentId = null;
      return write(args);
    });

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(200);
    expect(row.contextAccess).toBe(true);
  });

  it('is 409 granting access on a report with no review and no conversation', async () => {
    const res = await send('alice-request', { contextAccess: true });

    expect(res.status).toBe(409);
    expect((await json(res)).error?.code).toBe('NOTHING_TO_SHARE');
    expect(db.reports.find((r) => r.id === 'alice-request')).toMatchObject({
      contextAccess: false,
    });
  });

  it('grants a report with only a conversation from any workspace', async () => {
    // alice-request is from WS_B; she is acting in WS_A.
    db.reports.find((r) => r.id === 'alice-request')!.conversationId = 'conv-1';

    const res = await send('alice-request', { contextAccess: true });

    expect(res.status).toBe(200);
    expect(feedbackReportSchema.parse((await json(res)).data).contextAccess).toBe(true);
    expect(db.reports.find((r) => r.id === 'alice-request')).toMatchObject({
      contextAccess: true,
    });
    expect(db.reports.find((r) => r.id === 'alice-request')?.contextAccessChangedAt).not.toBeNull();
  });

  it('grants a report whose review is gone while its conversation remains', async () => {
    // As the database leaves it once the review is deleted: the id set null.
    db.reports[0].assessmentId = null;
    db.reports[0].conversationId = 'conv-1';

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(200);
    expect(db.reports[0]).toMatchObject({ contextAccess: true });
  });

  it('still asks a report naming a review, with a conversation, to be granted from its workspace', async () => {
    db.reports[0].conversationId = 'conv-1';
    signedIn(ALICE, WS_B);

    const res = await send('alice-old', { contextAccess: true });

    expect(res.status).toBe(409);
    expect((await json(res)).error?.code).toBe('NOT_IN_REVIEW_WORKSPACE');
    expect(db.reports[0]).toMatchObject({ contextAccess: false });
  });

  it('is 404 for another writer’s report, and leaves it alone', async () => {
    const res = await send('bob-1', { contextAccess: true });

    expect(res.status).toBe(404);
    expect(db.reports.find((r) => r.id === 'bob-1')).toMatchObject({ contextAccess: false });
  });

  it('is 400 for any other field', async () => {
    for (const body of [{}, { status: 'actioned' }, { contextAccess: true, message: 'edited' }]) {
      expect((await send('alice-old', body)).status).toBe(400);
    }
  });
});

describe('the route registry', () => {
  it('declares every feedback route as signed-in with no API key', () => {
    const ours = APP_ROUTES.filter((r) => r.path.startsWith('/api/v1/feedback'));

    expect(ours.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'GET /api/v1/feedback',
      'GET /api/v1/feedback/preview',
      'GET /api/v1/feedback/{id}/context',
      'PATCH /api/v1/feedback/{id}',
      'POST /api/v1/feedback',
      // The feedback conversation (t-116).
      'POST /api/v1/feedback/conversation',
      'POST /api/v1/feedback/conversation/{id}/report',
    ]);
    for (const route of ours) expect(route.auth).toEqual({ who: 'signed-in', apiKeyScope: null });
  });
});
