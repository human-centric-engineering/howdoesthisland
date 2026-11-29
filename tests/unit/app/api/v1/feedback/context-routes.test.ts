/**
 * The writer's two views of what the team would see (t-118):
 * GET /api/v1/feedback/{id}/context and GET /api/v1/feedback/preview.
 *
 * Real: the guard (session, API key), the query validation. Replaced: the
 * context builder (covered in `tests/unit/lib/app/feedback/context.test.ts`),
 * so these prove what each route asks it for and how it answers.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';

const mockEnv = vi.hoisted(() => ({
  NODE_ENV: 'test' as const,
  TENANCY_MODE: 'single',
  NEXT_PUBLIC_APP_URL: 'http://app.test',
  BETTER_AUTH_URL: 'http://app.test',
}));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), apiKey: vi.fn() }));
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));
vi.mock('@/lib/db/client', () => ({
  prisma: {
    orgMembership: { findUnique: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    aiApiKey: { findFirst: mocks.apiKey, update: vi.fn(async () => ({})) },
  },
}));

const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('@/lib/logging', () => ({ logger: log }));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => log) }));

const ctx = vi.hoisted(() => ({ reportContext: vi.fn(), previewContext: vi.fn() }));
vi.mock('@/lib/app/feedback/context', () => ctx);

import { GET as readContext } from '@/app/api/v1/feedback/[id]/context/route';
import { GET as preview } from '@/app/api/v1/feedback/preview/route';
import { createMockAuthSession } from '@/tests/helpers/auth';

const ALICE = 'cmuser0000000000000alice1';
const REPORT = 'cmreport000000000000000001';
const BASE = 'http://localhost/api/v1/feedback';
const KEY_HEADERS = { authorization: 'Bearer sk_deadbeefdeadbeefdeadbeefdeadbeef' };

const refused = { state: 'refused', reason: 'writer_left' };
const shown = {
  state: 'shown',
  context: {
    about: { kind: 'bug', section: null, item: null },
    review: { state: 'none' },
    rewrite: { state: 'none' },
    conversation: { state: 'none' },
  },
};

function signedIn() {
  const base = createMockAuthSession();
  mocks.getSession.mockResolvedValue({
    session: { ...base.session, userId: ALICE, activeOrgId: null },
    user: { ...base.user, id: ALICE },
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
    orgId: null,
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

const getContext = (id = REPORT, headers: Record<string, string> = {}) =>
  readContext(new NextRequest(`${BASE}/${id}/context`, { headers }), {
    params: Promise.resolve({ id }),
  });
const getPreview = (query: string, headers: Record<string, string> = {}) =>
  preview(new NextRequest(`${BASE}/preview?${query}`, { headers }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.apiKey.mockResolvedValue(null);
  ctx.reportContext.mockResolvedValue(shown);
  ctx.previewContext.mockResolvedValue(shown);
  signedIn();
});

describe('GET /api/v1/feedback/{id}/context', () => {
  it('refuses a request with no session', async () => {
    mocks.getSession.mockResolvedValue(null);

    expect((await getContext()).status).toBe(401);
    expect(ctx.reportContext).not.toHaveBeenCalled();
  });

  it('refuses an API key', async () => {
    withKey();

    expect((await getContext(REPORT, KEY_HEADERS)).status).toBe(403);
    expect(ctx.reportContext).not.toHaveBeenCalled();
  });

  it('reads the caller’s own report without needing the agreement, narrowed to them', async () => {
    const res = await getContext();

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(shown);
    expect(ctx.reportContext).toHaveBeenCalledWith(REPORT, {
      requireGrant: false,
      forUserId: ALICE,
    });
  });

  it('answers a refusal as 200 with its reason', async () => {
    ctx.reportContext.mockResolvedValue(refused);

    const res = await getContext();

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(refused);
  });

  it('is 404 for another writer’s report', async () => {
    ctx.reportContext.mockRejectedValue(new NotFoundError('Feedback not found'));

    expect((await getContext('cmreport000000000000000002')).status).toBe(404);
    expect(ctx.reportContext).toHaveBeenCalledWith('cmreport000000000000000002', {
      requireGrant: false,
      forUserId: ALICE,
    });
  });

  it('is 404 for a malformed id, as the registry says, reading nothing', async () => {
    const res = await getContext('x'.repeat(65));

    expect(res.status).toBe(404);
    expect(ctx.reportContext).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/feedback/preview', () => {
  it('refuses a request with no session', async () => {
    mocks.getSession.mockResolvedValue(null);

    expect((await getPreview('kind=bug')).status).toBe(401);
    expect(ctx.previewContext).not.toHaveBeenCalled();
  });

  it('refuses an API key', async () => {
    withKey();

    expect((await getPreview('kind=bug', KEY_HEADERS)).status).toBe(403);
    expect(ctx.previewContext).not.toHaveBeenCalled();
  });

  it('previews a note as written, for the caller, with the query as parsed', async () => {
    const res = await getPreview(
      'kind=review&assessmentId=cmassess000000000000000001&section=verdict'
    );

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(shown);
    expect(ctx.previewContext).toHaveBeenCalledWith(ALICE, {
      kind: 'review',
      assessmentId: 'cmassess000000000000000001',
      section: 'verdict',
    });
  });

  it('previews a conversation by its id alone', async () => {
    const res = await getPreview('conversationId=cmconv0000000000000000001');

    expect(res.status).toBe(200);
    expect(ctx.previewContext).toHaveBeenCalledWith(ALICE, {
      conversationId: 'cmconv0000000000000000001',
    });
  });

  it('is 404 for a conversation or review that is not the caller’s', async () => {
    ctx.previewContext.mockRejectedValue(new NotFoundError('Conversation not found'));

    expect((await getPreview('conversationId=cmconv0000000000000000002')).status).toBe(404);
  });

  it.each([
    ['a conversation id mixed with a kind', 'conversationId=cmconv0000000000000000001&kind=bug'],
    ['a section without an assessmentId', 'kind=review&section=verdict'],
    ['a rewriteId without an assessmentId', 'kind=rewrite&rewriteId=cmrewrite00000000000000001'],
    ['an item without an assessmentId', 'kind=review&item=rec-1'],
    ['an unknown kind', 'kind=rant'],
    ['no query at all', ''],
    ['a stray field', 'kind=bug&message=hello'],
    // What sending it as written would refuse, so the preview never shows it.
    ['a rewrite with no rewriteId', 'kind=rewrite&assessmentId=cmassess000000000000000001'],
    [
      'a rewriteId on a review report',
      'kind=review&assessmentId=cmassess000000000000000001&rewriteId=cmrewrite00000000000000001',
    ],
    ['a review report naming no review', 'kind=review'],
  ])('is 400 for %s, previewing nothing', async (_what, query) => {
    const res = await getPreview(query);

    expect(res.status).toBe(400);
    expect(ctx.previewContext).not.toHaveBeenCalled();
  });
});
