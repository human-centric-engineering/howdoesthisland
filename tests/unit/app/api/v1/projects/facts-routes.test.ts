/**
 * Tests: a project's facts routes (t-109).
 *
 * GET /api/v1/projects/{id}/facts · PATCH/DELETE …/facts/{factId}
 *
 * Real: the guard (session, API key and its scope, org entry at `multi`), the
 * validation and the service. Replaced: Prisma, by the facts service's small
 * stateful fake (`fake-facts.ts`) and the guard's own tables.
 *
 * Reach is tested against the service in tests/unit/lib/app/coaching/facts.test.ts.
 *
 * @see app/api/v1/projects/[id]/facts/
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { FactsState } from '@/tests/unit/lib/app/coaching/fake-facts';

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

const state = vi.hoisted(() => ({ current: null as unknown as FactsState }));
vi.mock('@/lib/db/client', async () => {
  const { factTables, emptyFactsState } = await import('@/tests/unit/lib/app/coaching/fake-facts');
  state.current = emptyFactsState();
  const client: Record<string, unknown> = {
    ...factTables(state.current),
    orgMembership: { findUnique: mocks.membership, findMany: vi.fn(async () => []) },
    orgSupportGrant: { findFirst: vi.fn(async () => null) },
    aiApiKey: { findFirst: mocks.apiKey, update: vi.fn(async () => ({})) },
    user: { findUnique: vi.fn(async () => null) },
    org: { findUnique: vi.fn(async () => null) },
  };
  client.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(client));
  return { prisma: client };
});
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('@/lib/logging', () => ({ logger: log }));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => log) }));

import { GET as list } from '@/app/api/v1/projects/[id]/facts/route';
import { DELETE as remove, PATCH as patch } from '@/app/api/v1/projects/[id]/facts/[factId]/route';
import { createMockAuthSession } from '@/tests/helpers/auth';
import { APP_ROUTES } from '@/lib/app/api/registry';
import { deletedFactSchema, factSchema } from '@/lib/app/coaching/wire';

const WS_A = 'org-a';
const WS_B = 'org-b';
const ALICE = 'cmuser0000000000000alice1';
const KEY_ID = 'cmkey000000000000000key1';

function signedIn(userId: string, orgId: string) {
  const base = createMockAuthSession();
  mocks.getSession.mockResolvedValue({
    session: { ...base.session, userId, activeOrgId: orgId },
    user: { ...base.user, id: userId },
  });
}

/** An API key of Alice's, bound to workspace A, with `scopes`. */
function withKey(scopes: string[]) {
  mocks.getSession.mockResolvedValue(null);
  mocks.apiKey.mockResolvedValue({
    id: KEY_ID,
    userId: ALICE,
    scopes,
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

const BASE = 'http://localhost/api/v1/projects';
const getList = (id: string, headers: Record<string, string> = {}) =>
  list(new NextRequest(`${BASE}/${id}/facts`, { headers }), { params: Promise.resolve({ id }) });
const send = (id: string, factId: string, body: unknown, headers: Record<string, string> = {}) =>
  patch(
    new NextRequest(`${BASE}/${id}/facts/${factId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, factId }) }
  );
const del = (id: string, factId: string) =>
  remove(new NextRequest(`${BASE}/${id}/facts/${factId}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id, factId }),
  });

interface Envelope {
  success: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}
const json = async (res: Response) => (await res.json()) as Envelope;

const fact = (id: string, over: Record<string, unknown>) => ({
  id,
  orgId: WS_A,
  statement: `Statement ${id}.`,
  reach: 'PROJECT',
  projectId: 'proj-a',
  originProjectId: 'proj-a',
  source: 'COACHING',
  sourceAssessmentId: null,
  createdByUserId: ALICE,
  createdAt: new Date(1),
  updatedAt: new Date(1),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  const s = state.current;
  s.projects.length = 0;
  s.projects.push(
    { id: 'proj-a', orgId: WS_A, name: 'Launch' },
    { id: 'proj-a2', orgId: WS_A, name: 'Help centre' },
    { id: 'proj-b', orgId: WS_B, name: 'Theirs' }
  );
  s.facts = [
    fact('own', {}),
    fact('wide', { reach: 'PROJECTS', projectId: null }),
    fact('theirs', { orgId: WS_B, projectId: 'proj-b', originProjectId: 'proj-b' }),
  ];
  mocks.membership.mockImplementation(
    async ({ where }: { where: { orgId_userId: { orgId: string } } }) =>
      where.orgId_userId.orgId === WS_A ? { role: 'MEMBER', org: { status: 'ACTIVE' } } : null
  );
  signedIn(ALICE, WS_A);
});

describe('GET /api/v1/projects/{id}/facts', () => {
  it('lists the facts in reach, as the registry declares them', async () => {
    const res = await getList('proj-a');

    expect(res.status).toBe(200);
    const facts = factSchema.array().parse((await json(res)).data);
    expect(facts.map((f) => [f.id, f.reach])).toEqual([
      ['own', 'project'],
      ['wide', 'projects'],
    ]);
  });

  it('lists only the facts kept for every project in another project', async () => {
    const facts = factSchema.array().parse((await json(await getList('proj-a2'))).data);

    expect(facts.map((f) => f.id)).toEqual(['wide']);
  });

  it("is 404 for another workspace's project", async () => {
    const res = await getList('proj-b');

    expect(res.status).toBe(404);
    expect((await json(res)).error?.code).toBe('NOT_FOUND');
  });

  it('takes an API key with the projects scope, and refuses one without it', async () => {
    withKey(['projects']);
    expect((await getList('proj-a', KEY_HEADERS)).status).toBe(200);

    withKey(['assess']);
    expect((await getList('proj-a', KEY_HEADERS)).status).toBe(403);
  });
});

describe('PATCH /api/v1/projects/{id}/facts/{factId}', () => {
  it('changes a statement and a reach, answering the fact', async () => {
    const res = await send('proj-a', 'own', {
      statement: 'Harlow & Finch cut errors by 40%.',
      reach: 'workspace',
    });

    expect(res.status).toBe(200);
    expect(factSchema.parse((await json(res)).data)).toMatchObject({
      id: 'own',
      statement: 'Harlow & Finch cut errors by 40%.',
      reach: 'workspace',
      fromProject: { id: 'proj-a', name: 'Launch' },
    });
    expect(state.current.facts[0]).toMatchObject({ reach: 'WORKSPACE', projectId: null });
  });

  it('is 400 for an empty body, an empty statement or an unknown reach', async () => {
    for (const body of [{}, { statement: '  ' }, { reach: 'everyone' }, { other: 1 }]) {
      const res = await send('proj-a', 'own', body);
      expect(res.status).toBe(400);
      expect((await json(res)).error?.code).toBe('VALIDATION_ERROR');
    }
    expect(state.current.facts[0]).toMatchObject({ statement: 'Statement own.', reach: 'PROJECT' });
  });

  it("is 404 for a fact out of the project's reach, or another workspace's", async () => {
    expect((await send('proj-a2', 'own', { statement: 'Changed.' })).status).toBe(404);
    expect((await send('proj-a', 'theirs', { statement: 'Changed.' })).status).toBe(404);
    expect((await send('proj-b', 'theirs', { statement: 'Changed.' })).status).toBe(404);
    expect(state.current.facts.map((f) => f.statement)).toEqual([
      'Statement own.',
      'Statement wide.',
      'Statement theirs.',
    ]);
  });
});

describe('DELETE /api/v1/projects/{id}/facts/{factId}', () => {
  it('deletes a fact in reach', async () => {
    const res = await del('proj-a2', 'wide');

    expect(res.status).toBe(200);
    expect(deletedFactSchema.parse((await json(res)).data)).toEqual({ id: 'wide' });
    expect(state.current.facts.map((f) => f.id)).toEqual(['own', 'theirs']);
  });

  it("is 404 for a fact out of reach, or another workspace's project", async () => {
    expect((await del('proj-a2', 'own')).status).toBe(404);
    expect((await del('proj-b', 'theirs')).status).toBe(404);
    expect(state.current.facts).toHaveLength(3);
  });
});

const PROJECTS_AUTH = { who: 'signed-in', apiKeyScope: 'projects' };

describe('the route registry', () => {
  it('declares the three routes with the projects scope, and none that creates a fact', () => {
    const declared = APP_ROUTES.filter((route) => route.path.includes('/facts')).map((route) => [
      route.method,
      route.path,
      route.auth,
    ]);

    expect(declared).toEqual([
      ['GET', '/api/v1/projects/{id}/facts', PROJECTS_AUTH],
      ['PATCH', '/api/v1/projects/{id}/facts/{factId}', PROJECTS_AUTH],
      ['DELETE', '/api/v1/projects/{id}/facts/{factId}', PROJECTS_AUTH],
    ]);
  });
});
