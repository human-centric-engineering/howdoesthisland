/**
 * The Insights drill-down route (t-124), through the real `withAdminAuth`,
 * the real service (`readWorkspace`) and figures, over a small stateful fake
 * of the rollup: facts, counts, workspaces and projects, each read filtered by
 * the `where` the code sends. So the purge test is a real before and after on
 * one store: the reviews, rewrites and shares a purge deletes go, their facts'
 * source ids are set null as the schema's SET NULL does, and the figures must
 * not move.
 *
 * Also: an org admin or owner who is not a platform admin is refused, for
 * their own workspace too, before any read; the read runs as system with a
 * reason naming the workspace; and no response carries a person, a copy or a
 * judge's reply, however much of one a read returned.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { ORG_ADMIN_ROLE, ORG_OWNER_ROLE } from '@/lib/tenancy/roles';

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'single' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const mockGetSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mockGetSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));

vi.mock('@/lib/db/client', () => ({
  prisma: {
    orgMembership: { findUnique: vi.fn(), findMany: vi.fn() },
    aiApiKey: { findFirst: vi.fn(), update: vi.fn() },
    insightFact: { findMany: vi.fn(), aggregate: vi.fn() },
    insightCount: { findMany: vi.fn(), aggregate: vi.fn() },
    org: { findUnique: vi.fn() },
    project: { findMany: vi.fn() },
  },
}));

const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => mockLog) }));
vi.mock('@/lib/logging', () => ({ logger: mockLog }));

import { GET } from '@/app/api/v1/admin/insights/workspaces/[id]/route';
import { insightsWorkspaceSchema, type InsightsWorkspace } from '@/lib/app/insights/wire';
import { prisma } from '@/lib/db/client';
import { createMockAuthSession } from '@/tests/helpers/auth';

const NOW = new Date('2026-11-30T15:00:00.000Z');
const ORG_ID = 'cmorg000000000000000000001';
const OTHER_ORG = 'cmorg000000000000000000002';
const PROJECT_ID = 'cmproject00000000000000001';
const GONE_PROJECT = 'cmproject00000000000000002';
const USER_ID = 'cmuser0000000000000000001';
const COPY = 'Buy now: the only landing page you will ever need.';
const REPLY = 'The judge thought the kairos was thin.';

// ─── The fake rollup ─────────────────────────────────────────────────────────

interface Fact {
  orgId: string;
  kind: 'REVIEW' | 'REWRITE' | 'COMPARISON' | 'BATCH' | 'SHARE';
  occurredAt: Date;
  assessmentId?: string | null;
  rewriteId?: string | null;
  setId?: string | null;
  shareId?: string | null;
  status?: string | null;
  profile?: string | null;
  setKind?: 'COMPARISON' | 'BATCH' | null;
  via?: 'APP' | 'API' | 'MCP' | null;
  judgeFailures?: number | null;
  overall?: number | null;
  baseOverall?: number | null;
  projectId?: string | null;
  coached?: boolean | null;
  [extra: string]: unknown;
}

interface Count {
  orgId: string;
  day: Date;
  metric: string;
  count: number;
}

const store = {
  facts: [] as Fact[],
  counts: [] as Count[],
  orgs: [] as { id: string; name: string; createdAt: Date }[],
  projects: [] as { id: string; orgId: string; name: string }[],
  /** The source rows a purge deletes: reviews, rewrites and shares, by id. */
  sources: new Set<string>(),
};

interface Bounds {
  gte: Date;
  lt: Date;
}
const within = (at: Date, b?: Bounds) => !b || (at >= b.gte && at < b.lt);

/** Only what `select` asked for, as Prisma answers: plus the leaky extras, which must still not leak. */
function pick<T extends object>(row: T, select: Record<string, boolean>): Record<string, unknown> {
  const out: Record<string, unknown> = { userId: USER_ID, text: COPY, reply: REPLY };
  for (const key of Object.keys(select)) out[key] = (row as Record<string, unknown>)[key] ?? null;
  return out;
}

function wireFake() {
  vi.mocked(prisma.insightFact.findMany).mockImplementation((async (args: {
    where: { orgId: string; occurredAt?: Bounds };
    select: Record<string, boolean>;
  }) =>
    store.facts
      .filter((f) => f.orgId === args.where.orgId && within(f.occurredAt, args.where.occurredAt))
      .map((f) => pick(f, args.select))) as never);
  vi.mocked(prisma.insightFact.aggregate).mockImplementation((async (args: {
    where: { orgId: string };
  }) => {
    const times = store.facts
      .filter((f) => f.orgId === args.where.orgId)
      .map((f) => f.occurredAt.getTime());
    return {
      _min: { occurredAt: times.length ? new Date(Math.min(...times)) : null },
      _max: { occurredAt: times.length ? new Date(Math.max(...times)) : null },
    };
  }) as never);
  vi.mocked(prisma.insightCount.aggregate).mockImplementation((async (args: {
    where: { orgId: string };
  }) => {
    const days = store.counts
      .filter((c) => c.orgId === args.where.orgId)
      .map((c) => c.day.getTime());
    return {
      _min: { day: days.length ? new Date(Math.min(...days)) : null },
      _max: { day: days.length ? new Date(Math.max(...days)) : null },
    };
  }) as never);
  vi.mocked(prisma.insightCount.findMany).mockImplementation((async (args: {
    where: { orgId: string; day?: Bounds };
    select: Record<string, boolean>;
  }) =>
    store.counts
      .filter((c) => c.orgId === args.where.orgId && within(c.day, args.where.day))
      .map((c) => pick(c, args.select))) as never);
  vi.mocked(prisma.org.findUnique).mockImplementation((async (args: { where: { id: string } }) => {
    const org = store.orgs.find((o) => o.id === args.where.id);
    return org ? { ...org, ownerEmail: 'writer@example.test' } : null;
  }) as never);
  vi.mocked(prisma.project.findMany).mockImplementation((async (args: {
    where: { id: { in: string[] }; orgId: string };
  }) =>
    store.projects
      .filter((p) => args.where.id.in.includes(p.id) && p.orgId === args.where.orgId)
      .map(({ id, name }) => ({ id, name, brief: COPY }))) as never);
}

/** A retention purge of the workspace: its source rows go, and each fact's link is set null. */
function purge(orgId: string) {
  for (const fact of store.facts.filter((f) => f.orgId === orgId)) {
    for (const key of ['assessmentId', 'rewriteId', 'setId', 'shareId'] as const) {
      const id = fact[key];
      if (id) store.sources.delete(id);
      fact[key] = null;
    }
  }
}

const at = (iso: string) => new Date(`${iso}T10:00:00.000Z`);

/**
 * The seeded workspace, in the range 2026-11-02 (a Monday) to 2026-11-15:
 * week 1 has a full and a quick review (scores 40 and 60), a failed API
 * review with two failed judges, a completed and a failed rewrite (one
 * coached), and a share; week 2 has a comparison with an original in the
 * named project (20 → 70) and one in a project deleted since (50 → 45), its
 * two MCP drafts, and a batch. Outside: a review the day before the range,
 * and another workspace's review in it. Counts: three reports opened, a
 * refusal for credits, a review deleted soon, and one count the day after.
 */
function seed() {
  store.facts = [];
  store.counts = [];
  store.sources = new Set();
  store.orgs = [
    { id: ORG_ID, name: 'Acme', createdAt: new Date('2026-10-20T09:00:00.000Z') },
    { id: OTHER_ORG, name: 'Other', createdAt: new Date('2026-10-01T09:00:00.000Z') },
  ];
  store.projects = [{ id: PROJECT_ID, orgId: ORG_ID, name: 'Spring launch' }];
  const add = (fact: Fact) => {
    for (const key of ['assessmentId', 'rewriteId', 'setId', 'shareId'] as const) {
      const id = fact[key];
      if (id) store.sources.add(id);
    }
    store.facts.push({ text: COPY, reply: REPLY, ...fact });
  };
  const review = (id: string, day: string, extra: Partial<Fact>) =>
    add({
      orgId: ORG_ID,
      kind: 'REVIEW',
      occurredAt: at(day),
      assessmentId: id,
      status: 'COMPLETED',
      profile: 'full',
      setKind: null,
      via: 'APP',
      judgeFailures: 0,
      overall: null,
      projectId: null,
      ...extra,
    });

  review('a1', '2026-11-01', { overall: 99 }); // the day before the range
  review('a2', '2026-11-03', { overall: 40 });
  review('a3', '2026-11-04', { profile: 'quick', overall: 60 });
  review('a4', '2026-11-05', { status: 'FAILED', via: 'API', judgeFailures: 2 });
  add({
    orgId: ORG_ID,
    kind: 'REWRITE',
    occurredAt: at('2026-11-05'),
    rewriteId: 'r1',
    status: 'COMPLETED',
    coached: true,
  });
  add({
    orgId: ORG_ID,
    kind: 'REWRITE',
    occurredAt: at('2026-11-06'),
    rewriteId: 'r2',
    status: 'FAILED',
    coached: false,
  });
  add({ orgId: ORG_ID, kind: 'SHARE', occurredAt: at('2026-11-07'), shareId: 's1' });
  review('a5', '2026-11-10', {
    setKind: 'COMPARISON',
    via: 'MCP',
    overall: 70,
    projectId: PROJECT_ID,
  });
  review('a6', '2026-11-10', {
    setKind: 'COMPARISON',
    via: 'MCP',
    overall: 45,
    projectId: GONE_PROJECT,
  });
  add({
    orgId: ORG_ID,
    kind: 'COMPARISON',
    occurredAt: at('2026-11-10'),
    setId: 'c1',
    overall: 70,
    baseOverall: 20,
    projectId: PROJECT_ID,
  });
  add({
    orgId: ORG_ID,
    kind: 'COMPARISON',
    occurredAt: at('2026-11-11'),
    setId: 'c2',
    overall: 45,
    baseOverall: 50,
    projectId: GONE_PROJECT,
  });
  add({ orgId: ORG_ID, kind: 'BATCH', occurredAt: at('2026-11-12'), setId: 'b1' });
  add({
    orgId: OTHER_ORG,
    kind: 'REVIEW',
    occurredAt: at('2026-11-03'),
    assessmentId: 'x1',
    status: 'COMPLETED',
    profile: 'full',
    via: 'APP',
    overall: 10,
  });

  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  store.counts.push(
    { orgId: ORG_ID, day: day('2026-11-03'), metric: 'REPORT_OPENED', count: 3 },
    { orgId: ORG_ID, day: day('2026-11-05'), metric: 'REVIEW_REFUSED_CREDITS', count: 1 },
    { orgId: ORG_ID, day: day('2026-11-06'), metric: 'REVIEW_DELETED_SOON', count: 1 },
    { orgId: ORG_ID, day: day('2026-11-16'), metric: 'REPORT_OPENED', count: 9 }, // after the range
    { orgId: OTHER_ORG, day: day('2026-11-03'), metric: 'REPORT_OPENED', count: 7 }
  );
}

// ─── Calls ───────────────────────────────────────────────────────────────────

const RANGE = '?from=2026-11-02&to=2026-11-15';

const call = (orgId: string, query = RANGE) =>
  GET(
    new Request(
      `http://localhost/api/v1/admin/insights/workspaces/${orgId}${query}`
    ) as unknown as NextRequest,
    { params: Promise.resolve({ id: orgId }) }
  );

async function read(orgId = ORG_ID, query = RANGE): Promise<InsightsWorkspace> {
  const res = await call(orgId, query);
  expect(res.status).toBe(200);
  const { data } = (await res.json()) as { data: unknown };
  return insightsWorkspaceSchema.parse(data);
}

function session(role: 'USER' | 'ADMIN', activeOrgId: string | null = null) {
  const base = createMockAuthSession();
  return { session: { ...base.session, activeOrgId }, user: { ...base.user, role } };
}

const READS = [
  prisma.insightFact.findMany,
  prisma.insightFact.aggregate,
  prisma.insightCount.findMany,
  prisma.insightCount.aggregate,
  prisma.org.findUnique,
  prisma.project.findMany,
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  mockGetSession.mockResolvedValue(session('ADMIN'));
  vi.mocked(prisma.aiApiKey.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue(null);
  seed();
  wireFake();
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('who may call it', () => {
  it('refuses a caller with no session, before any read', async () => {
    mockGetSession.mockResolvedValue(null);
    expect((await call(ORG_ID)).status).toBe(401);
    for (const r of READS) expect(r).not.toHaveBeenCalled();
  });

  it('refuses a USER, before any read', async () => {
    mockGetSession.mockResolvedValue(session('USER'));
    expect((await call(ORG_ID)).status).toBe(403);
    for (const r of READS) expect(r).not.toHaveBeenCalled();
  });

  it.each([
    ['admin', ORG_ADMIN_ROLE],
    ['owner', ORG_OWNER_ROLE],
  ])(
    'refuses a workspace %s who is not a platform admin, for their own workspace too',
    async (_label, role) => {
      mockGetSession.mockResolvedValue(session('USER', ORG_ID));
      // They are in their workspace, as an active member: the guard enters it, then refuses.
      vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue({
        role,
        org: { status: 'ACTIVE' },
      } as never);
      expect((await call(ORG_ID)).status).toBe(403);
      for (const r of READS) expect(r).not.toHaveBeenCalled();
    }
  );
});

describe('a platform admin', () => {
  it('reads the seeded workspace’s exact figures, and nothing of the other’s', async () => {
    const data = await read();
    expect(data.range).toEqual({ from: '2026-11-02', to: '2026-11-15' });
    expect(data.workspace).toEqual({
      id: ORG_ID,
      name: 'Acme',
      createdAt: '2026-10-20T09:00:00.000Z',
    });
    // First and last are over everything the workspace has, not the range:
    // its first fact (the day before the range), and the report it opened on
    // 16 Nov, after its last fact (12 Nov), by that count's UTC day.
    expect(data.firstActivity).toBe('2026-11-01T10:00:00.000Z');
    expect(data.lastActivity).toBe('2026-11-16T00:00:00.000Z');

    expect(data.totals.reviews).toEqual({ quick: 1, full: 2, focused: 0, comparison: 2, batch: 0 });
    expect(data.totals.waysIn).toEqual({ app: 2, api: 1, mcp: 2 });
    expect(data.totals.ended).toEqual({ completed: 4, partial: 0, failed: 1, cancelled: 0 });
    expect(data.totals.judgeFailures).toBe(2);
    expect(data.totals.rewrites).toEqual({ total: 2, failed: 1, coached: 1 });
    expect([data.totals.comparisons, data.totals.batches, data.totals.shares]).toEqual([2, 1, 1]);
    // Exact below 5: nothing is hidden within one workspace.
    expect(data.totals.counted.reportsOpened).toBe(3);
    expect(data.totals.counted.refusals.reviewCredits).toBe(1);
    expect(data.totals.counted.deleted.soon).toBe(1);

    expect(data.weeks).toEqual([
      {
        week: '2026-11-02',
        reviews: 3,
        rewrites: 2,
        comparisons: 0,
        shares: 1,
        scored: 2,
        meanScore: 50,
      },
      {
        week: '2026-11-09',
        reviews: 2,
        rewrites: 0,
        comparisons: 2,
        shares: 0,
        scored: 2,
        meanScore: 57.5,
      },
    ]);

    expect(data.lift.overall).toEqual({
      comparisons: 2,
      base: 35,
      draft: 57.5,
      lift: 22.5,
      improved: 1,
    });
    expect(data.lift.byProject).toEqual([
      {
        project: { id: PROJECT_ID, name: 'Spring launch' },
        comparisons: 1,
        base: 20,
        draft: 70,
        lift: 50,
        improved: 1,
      },
      {
        project: { id: GONE_PROJECT, name: null },
        comparisons: 1,
        base: 50,
        draft: 45,
        lift: -5,
        improved: 0,
      },
    ]);
  });

  it('dates a workspace’s activity by its counted actions when it has no facts', async () => {
    store.facts = store.facts.filter((f) => f.orgId !== ORG_ID);
    const data = await read();
    expect(data.firstActivity).toBe('2026-11-03T00:00:00.000Z');
    expect(data.lastActivity).toBe('2026-11-16T00:00:00.000Z');
  });

  it('reads the same figures after the workspace’s period is purged', async () => {
    const before = await read();
    purge(ORG_ID);
    expect(store.sources.size).toBe(1); // only the other workspace's review is left
    expect(
      store.facts
        .filter((f) => f.orgId === ORG_ID)
        .every((f) => !f.assessmentId && !f.rewriteId && !f.setId && !f.shareId)
    ).toBe(true);
    expect(await read()).toEqual(before);
  });

  it('reads as system, with a reason naming the workspace', async () => {
    await read();
    expect(mockLog.info).toHaveBeenCalledWith('Entering system tenant scope', {
      reason: `app.insights: workspace ${ORG_ID}`,
    });
  });

  it('reads only this workspace’s facts and counts, over the range', async () => {
    await read();
    const bounds = {
      gte: new Date('2026-11-02T00:00:00.000Z'),
      lt: new Date('2026-11-16T00:00:00.000Z'),
    };
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls[0][0]?.where).toEqual({
      orgId: ORG_ID,
      occurredAt: bounds,
    });
    expect(vi.mocked(prisma.insightCount.findMany).mock.calls[0][0]?.where).toEqual({
      orgId: ORG_ID,
      day: bounds,
    });
    expect(vi.mocked(prisma.project.findMany).mock.calls[0][0]?.where).toEqual({
      id: { in: [PROJECT_ID, GONE_PROJECT] },
      orgId: ORG_ID,
    });
  });

  it('carries no person, no copy and no judge reply, whatever a read returned', async () => {
    const body = JSON.stringify(await (await call(ORG_ID)).json());
    for (const leaked of [USER_ID, COPY, REPLY, 'writer@example.test']) {
      expect(body).not.toContain(leaked);
    }
    const keys = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          keys.add(key);
          walk(inner);
        }
      }
    };
    walk(JSON.parse(body));
    for (const key of ['userId', 'text', 'reply', 'result', 'brief', 'email', 'ownerEmail']) {
      expect(keys).not.toContain(key);
    }
  });

  it('asks the database for no person and no content', async () => {
    await read();
    for (const r of READS) {
      for (const [args] of vi.mocked(r).mock.calls as unknown as [Record<string, unknown>][]) {
        const asked = JSON.stringify(args.select ?? {});
        for (const column of ['userId', 'text', 'result', 'reply', 'brief', 'email']) {
          expect(asked).not.toContain(`"${column}"`);
        }
      }
    }
  });

  it('reads no projects when no comparison had an original', async () => {
    store.facts = store.facts.filter((f) => f.kind !== 'COMPARISON');
    const data = await read();
    expect(data.lift.overall).toEqual({
      comparisons: 0,
      base: null,
      draft: null,
      lift: null,
      improved: 0,
    });
    expect(data.lift.byProject).toEqual([]);
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('answers a workspace with nothing yet: noughts, no activity and no means', async () => {
    store.orgs.push({ id: 'cmorg000000000000000000003', name: 'New', createdAt: NOW });
    const data = await read('cmorg000000000000000000003');
    expect(data.firstActivity).toBeNull();
    expect(data.lastActivity).toBeNull();
    expect(data.weeks.every((w) => w.reviews === 0 && w.meanScore === null)).toBe(true);
  });
});

describe('what it refuses', () => {
  it('answers 404 for a workspace that does not exist', async () => {
    const res = await call('cmorg000000000000000000099');
    expect(res.status).toBe(404);
    expect(prisma.insightFact.findMany).not.toHaveBeenCalled();
  });

  it('answers 404 for the install org, which is not a workspace, without reading it', async () => {
    store.orgs.push({ id: 'install', name: 'Install', createdAt: NOW });
    expect((await call('install')).status).toBe(404);
    expect(prisma.org.findUnique).not.toHaveBeenCalled();
    expect(prisma.insightFact.findMany).not.toHaveBeenCalled();
  });

  it('refuses an id that is not one, naming `id` (which a page reads as not found), before any read', async () => {
    const res = await call('not an id!');
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as { error: { details: { errors: { path: string }[] } } };
    expect(error.details.errors[0].path).toBe('id');
    for (const r of READS) expect(r).not.toHaveBeenCalled();
  });

  it('refuses a range past 366 days, before any read', async () => {
    expect((await call(ORG_ID, '?from=2025-11-30&to=2026-12-01')).status).toBe(400);
    for (const r of READS) expect(r).not.toHaveBeenCalled();
  });
});
