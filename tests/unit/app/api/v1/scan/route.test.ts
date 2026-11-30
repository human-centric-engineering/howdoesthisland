/**
 * Tests: POST /api/v1/scan — the quick scan (t-24, D14), behind its switch
 * (t-61), open to anyone (t-68): signed out, the scores and a caveat; with a
 * session or an `assess` key, the full result. A free review code is ignored.
 *
 * The guard is real: a session or key goes through `withAuth`, which looks
 * the key up and enters its workspace, so a refused workspace is refused
 * here too. Only the Prisma reads it makes are stood in for.
 *
 * At `TENANCY_MODE=multi`, with no tenant context: the reconciliation's
 * hypothesis was that the scan needs no org because it reads only the
 * framework tables, which are shared config. The route, the service, the
 * store and the engine run for real, on the committed 0.5.1 file in the
 * framework store's in-memory repo. Prisma is a stand-in that records any
 * model it is asked for, so "stores nothing" is checked as "touched nothing".
 * `CODES` holds review-code rows, so a test can show a code is never read.
 *
 * The per-IP cap is checked through the real rate-limit dispatcher, which
 * loads `lib/app/rate-limit.ts` the way the proxy does.
 *
 * @see app/api/v1/scan/route.ts
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';

interface MockEnv {
  NODE_ENV: 'test' | 'production';
  TENANCY_MODE: string;
  CULTURE_MODULE_ENABLED: boolean;
  QUICK_SCAN_ENABLED: boolean | undefined;
}
const mockEnv = vi.hoisted((): MockEnv => ({
  NODE_ENV: 'test',
  TENANCY_MODE: 'multi',
  CULTURE_MODULE_ENABLED: true,
  QUICK_SCAN_ENABLED: true,
}));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

/** Every Prisma model the code under test asked for. */
const touched = vi.hoisted(() => [] as string[]);
/** Review code rows by their canonical code, for `checkCode`. */
const CODES = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  membership: vi.fn(),
  apiKey: vi.fn(),
  /** The day's count (t-121): the one write a scan makes. */
  countUpsert: vi.fn(async (_args: unknown) => ({})),
}));
vi.mock('@/lib/db/client', () => {
  // The reads the guard makes, and the code `checkCode` reads; any other
  // model is recorded and answers nothing.
  const models: Record<string, unknown> = {
    reviewCode: {
      findUnique: vi.fn(({ where }: { where: { code: string } }) =>
        Promise.resolve(CODES.get(where.code) ?? null)
      ),
    },
    orgMembership: { findUnique: mocks.membership, findMany: vi.fn(async () => []) },
    orgSupportGrant: { findFirst: vi.fn(async () => null) },
    aiApiKey: { findFirst: mocks.apiKey, update: vi.fn(async () => ({})) },
    user: { findUnique: vi.fn(async () => null) },
    org: { findUnique: vi.fn(async () => null) },
    insightCount: { upsert: mocks.countUpsert },
  };
  return {
    prisma: new Proxy(
      {},
      {
        get(_target, model) {
          touched.push(String(model));
          return models[String(model)] ?? new Proxy({}, { get: () => vi.fn() });
        },
      }
    ),
  };
});
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('@/lib/logging', () => ({ logger: log }));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => log) }));
vi.mock('@/lib/orchestration/maintenance/idle-gate', () => ({ noteMaintenanceWork: vi.fn() }));
vi.mock('@/lib/app/frameworks/repo', async () => {
  const { FakeFrameworkRepo: Fake } = await import('@/tests/unit/lib/app/frameworks/fake-repo');
  return { prismaFrameworkRepo: new Fake() };
});
vi.mock('@/lib/app/frameworks/api/catalog', async () => {
  const { fakeCatalog, FakeFrameworkRepo: Fake } =
    await import('@/tests/unit/lib/app/frameworks/fake-repo');
  const { prismaFrameworkRepo: repo } = await import('@/lib/app/frameworks/repo');
  if (!(repo instanceof Fake)) throw new Error('the repo mock did not apply');
  return { prismaFrameworkCatalog: fakeCatalog(repo) };
});

import { POST } from '@/app/api/v1/scan/route';
import { howDoesThisLand } from '@/lib/app/frameworks/howdoesthisland/definition';
import { importVersion, publishVersion } from '@/lib/app/frameworks/store';
import { prismaFrameworkRepo } from '@/lib/app/frameworks/repo';
import { FakeFrameworkRepo, OPEN_GATE } from '@/tests/unit/lib/app/frameworks/fake-repo';
import { getTenantContext } from '@/lib/tenancy/context';
import { MAX_CONTENT_CHARS, SCANS_PER_MINUTE } from '@/lib/app/assessments/limits';
import { quickScanSummarySchema, quickScanViewSchema } from '@/lib/app/api/registry';
import { QUICK_SCAN_CAVEAT } from '@/lib/app/quick-scan/summary';
import { createMockAuthSession } from '@/tests/helpers/auth';

const RAW = readFileSync('lib/app/frameworks/howdoesthisland/data/model-0.5.1.json', 'utf8');
const TEXT =
  'We cut onboarding from two weeks to two days. Teams like yours save forty hours a month. Book a demo this week.';

function repo(): FakeFrameworkRepo {
  if (!(prismaFrameworkRepo instanceof FakeFrameworkRepo)) throw new Error('repo not mocked');
  return prismaFrameworkRepo;
}

const DAY = 24 * 60 * 60 * 1000;

const WS_A = 'org-a';
const WS_SUSPENDED = 'org-suspended';
const ALICE = 'cmuser0000000000000alice1';
const KEY_HEADERS = { Authorization: 'Bearer sk_deadbeefdeadbeefdeadbeefdeadbeef' };

/** Alice signed in, acting in `orgId`. */
function signedIn(orgId: string = WS_A): void {
  const base = createMockAuthSession();
  mocks.getSession.mockResolvedValue({
    session: { ...base.session, userId: ALICE, activeOrgId: orgId },
    user: { ...base.user, id: ALICE },
  });
}

/** An API key of Alice's, minted in `orgId`, with `scopes`. */
function withKey(scopes: string[], orgId: string = WS_A): void {
  mocks.apiKey.mockResolvedValue({
    id: 'cmkey000000000000000key1',
    userId: ALICE,
    scopes,
    rateLimitRpm: null,
    expiresAt: null,
    createdAt: new Date(),
    orgId,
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

/** A review code row as `checkCode` reads it. */
function codeRow(code: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `id-${code}`,
    code,
    creditsPerRedemption: 500,
    maxRedemptions: 3,
    expiresAt: new Date(Date.now() + 30 * DAY),
    revokedAt: null,
    _count: { redemptions: 0 },
    ...over,
  };
}

/** Codes as people type them, and their rows. */
const ACTIVE = 'abcd-efgh-jkmn';
const EXPIRED = 'BCDE-FGHJ-KMNP';
const REVOKED = 'CDEF-GHJK-MNPQ';
const USED_UP = 'DEFG-HJKM-NPQR';
const UNKNOWN = 'EFGH-JKMN-PQRS';

function seedCodes(): void {
  CODES.clear();
  CODES.set('ABCDEFGHJKMN', codeRow('ABCDEFGHJKMN'));
  CODES.set('BCDEFGHJKMNP', codeRow('BCDEFGHJKMNP', { expiresAt: new Date(Date.now() - DAY) }));
  CODES.set('CDEFGHJKMNPQ', codeRow('CDEFGHJKMNPQ', { revokedAt: new Date(Date.now() - DAY) }));
  CODES.set('DEFGHJKMNPQR', codeRow('DEFGHJKMNPQR', { _count: { redemptions: 3 } }));
}

/**
 * POST a scan. Unless `body` names its own `code` (or is sent raw), it
 * carries `ACTIVE`, which the quick scan ignores (t-68): a code makes no
 * difference to what anyone gets.
 */
function scan(body: unknown, raw = false, headers: Record<string, string> = {}): Promise<Response> {
  const withCode =
    !raw && typeof body === 'object' && body !== null && !('code' in body)
      ? { ...body, code: ACTIVE }
      : body;
  return POST(
    new NextRequest('http://localhost/api/v1/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: raw ? String(body) : JSON.stringify(withCode),
    })
  );
}

/** A scan by a caller sending only what `body` holds: no code added. */
const scanAs = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  scan({ code: undefined, ...body }, false, headers);

interface Envelope {
  success: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; details?: Record<string, unknown> };
}
const read = async (res: Response) => (await res.json()) as Envelope;

async function refusal(res: Response) {
  const body = await read(res);
  expect(body.success).toBe(false);
  return { status: res.status, code: body.error?.code, details: body.error?.details };
}

beforeAll(async () => {
  await importVersion(repo(), howDoesThisLand, RAW);
  await publishVersion(
    repo(),
    howDoesThisLand.slug,
    '0.5.1',
    OPEN_GATE,
    new Date('2026-11-12T21:50:46Z')
  );
});

beforeEach(() => {
  touched.length = 0;
  mocks.getSession.mockReset();
  mocks.getSession.mockResolvedValue(null);
  mocks.apiKey.mockReset();
  mocks.apiKey.mockResolvedValue(null);
  mocks.countUpsert.mockReset();
  mocks.countUpsert.mockResolvedValue({});
  // Alice is a member of workspace A, which is active, and of one that is suspended.
  mocks.membership.mockReset();
  mocks.membership.mockImplementation(
    async ({ where }: { where: { orgId_userId: { userId: string; orgId: string } } }) => {
      const { userId, orgId } = where.orgId_userId;
      if (userId !== ALICE) return null;
      if (orgId === WS_A) return { role: 'MEMBER', org: { status: 'ACTIVE' } };
      if (orgId === WS_SUSPENDED) return { role: 'MEMBER', org: { status: 'SUSPENDED' } };
      return null;
    }
  );
  mockEnv.CULTURE_MODULE_ENABLED = true;
  mockEnv.QUICK_SCAN_ENABLED = true;
  seedCodes();
});

describe('POST /api/v1/scan signed out, at multi (t-68)', () => {
  it('answers the scores and a caveat, and nothing else, as the registry declares it', async () => {
    expect(getTenantContext()).toBeNull();
    const res = await scanAs({ text: TEXT, context: { contentType: 'sales_email' } });

    expect(res.status).toBe(200);
    const body = await read(res);
    expect(quickScanSummarySchema.parse(body.data)).toEqual(body.data);
    expect(body.data).toMatchObject({
      framework: { slug: 'howdoesthisland', version: '0.5.1' },
      wordCount: 22,
      overall: expect.any(Number),
      band: expect.any(String),
      caveat: QUICK_SCAN_CAVEAT,
    });
    // Each appeal's score, in the version's order, and no matched lines or notes:
    // a free, open scan must not be a way to probe the model's patterns.
    const appeals = body.data?.appeals as { id: string; score: number }[];
    expect(appeals.map((a) => a.id)).toEqual(['ethos', 'pathos', 'logos', 'kairos']);
    expect(body.data).not.toHaveProperty('result');
    expect(body.data).not.toHaveProperty('context');
    expect(JSON.stringify(body.data)).not.toContain('"highlights"');
    // Nothing stored but the day's count (t-121), and nothing read outside the framework store.
    expect(touched).toEqual(['insightCount']);
  });

  it('is deterministic: the same text and context score the same', async () => {
    const first = await read(await scanAs({ text: TEXT }));
    const second = await read(await scanAs({ text: TEXT }));
    expect(second.data).toEqual(first.data);
  });

  it('scores against the version asked for', async () => {
    const res = await scanAs({ text: TEXT, framework: 'howdoesthisland', version: '0.5.1' });
    expect(res.status).toBe(200);
  });

  it('ignores a code it could not even parse as one, rather than refusing the scan', async () => {
    for (const code of ['A'.repeat(65), 42]) {
      expect((await scanAs({ text: TEXT, code })).status).toBe(200);
    }
  });

  it.each([
    ['active', ACTIVE],
    ['expired', EXPIRED],
    ['revoked', REVOKED],
    ['used-up', USED_UP],
    ['unknown', UNKNOWN],
    ['malformed', 'not a code'],
  ])('ignores a free review code (%s): the same scores, and no code read', async (_label, code) => {
    const withCode = await read(await scanAs({ text: TEXT, code }));
    const without = await read(await scanAs({ text: TEXT }));
    expect(withCode.data).toEqual(without.data);
    expect(touched).toEqual(['insightCount', 'insightCount']);
  });
});

describe('counting the quick scan (t-121)', () => {
  /** The one count write a scan made: its unique key and its create. */
  function countWritten() {
    expect(mocks.countUpsert).toHaveBeenCalledTimes(1);
    return mocks.countUpsert.mock.calls[0]?.[0] as {
      where: { orgId_day_metric: Record<string, unknown> };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    };
  }

  it('adds one to the install’s signed-out scans for the day, naming nobody and keeping no text', async () => {
    expect((await scanAs({ text: TEXT })).status).toBe(200);
    const write = countWritten();
    expect(write.where.orgId_day_metric).toEqual({
      orgId: 'install',
      day: expect.any(Date),
      metric: 'QUICK_SCAN_SIGNED_OUT',
    });
    // Only the key and the count: no user, no text.
    expect(write.create).toEqual({ ...write.where.orgId_day_metric, count: 1 });
    expect(write.update).toEqual({ count: { increment: 1 } });
    expect(JSON.stringify(write)).not.toContain('onboarding');
  });

  it('counts a member’s scan as signed in, on the install, not their workspace', async () => {
    signedIn();
    expect((await scan({ text: TEXT })).status).toBe(200);
    expect(countWritten().where.orgId_day_metric).toMatchObject({
      orgId: 'install',
      metric: 'QUICK_SCAN_SIGNED_IN',
    });
    expect(JSON.stringify(countWritten())).not.toContain(ALICE);
  });

  it('answers the same scan when the count cannot be written', async () => {
    const counted = await read(await scanAs({ text: TEXT }));
    mocks.countUpsert.mockRejectedValue(new Error('database down'));
    const res = await scanAs({ text: TEXT });
    expect(res.status).toBe(200);
    expect((await read(res)).data).toEqual(counted.data);
    expect(log.warn).toHaveBeenCalledWith('Insight count not written', {
      metric: 'QUICK_SCAN_SIGNED_OUT',
      error: 'database down',
    });
  });

  it('counts nothing for a scan it refuses', async () => {
    await scan({ text: '  ' });
    await scan({ url: 'https://example.com' });
    expect(mocks.countUpsert).not.toHaveBeenCalled();
  });
});

describe('the quick-scan switch (t-61)', () => {
  it('404 NOT_FOUND while it is off, whoever calls, before the body is read', async () => {
    mockEnv.QUICK_SCAN_ENABLED = false;
    signedIn();
    withKey(['assess']);

    expect(await refusal(await scan({ text: TEXT }))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(await refusal(await scan('{not json', true))).toMatchObject({ status: 404 });
    expect(await refusal(await scanAs({ text: TEXT }, KEY_HEADERS))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.apiKey).not.toHaveBeenCalled();
    expect(touched).toEqual([]);
  });

  it('is on when unset, production included (t-68), and off only when set false', async () => {
    mockEnv.QUICK_SCAN_ENABLED = undefined;
    Object.assign(mockEnv, { NODE_ENV: 'production' });
    try {
      expect((await scan({ text: TEXT })).status).toBe(200);
    } finally {
      Object.assign(mockEnv, { NODE_ENV: 'test' });
    }
    expect((await scan({ text: TEXT })).status).toBe(200);
    mockEnv.QUICK_SCAN_ENABLED = false;
    expect((await scan({ text: TEXT })).status).toBe(404);
  });
});

describe('who gets the full result (t-61, t-68)', () => {
  it('a signed-in member, through the guard, inside their workspace, gets the full result', async () => {
    signedIn();
    const res = await scanAs({ text: TEXT });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(quickScanViewSchema.parse(body.data)).toEqual(body.data);
    expect(body.data).toHaveProperty('result');
    // The result is the quick scan's alone: no judge, no AI.
    expect(JSON.stringify(body.data?.result)).not.toContain('"source":"ai"');
    expect(mocks.membership).toHaveBeenCalled();
    expect(touched).not.toContain('reviewCode');
  });

  it('a signed-in member sending a code is let in on the session, and the code is not read', async () => {
    signedIn();
    expect((await scanAs({ text: TEXT, code: UNKNOWN })).status).toBe(200);
    // Not validated either: a member's code is ignored, whatever it holds.
    expect((await scanAs({ text: TEXT, code: 42 })).status).toBe(200);
    expect((await scanAs({ text: TEXT, code: 'A'.repeat(65) })).status).toBe(200);
    expect(touched).not.toContain('reviewCode');
  });

  it('an API key with the assess scope, entering the workspace it was minted in, gets the full result', async () => {
    withKey(['assess']);
    const res = await scanAs({ text: TEXT }, KEY_HEADERS);
    expect(res.status).toBe(200);
    expect((await read(res)).data).toHaveProperty('result');
    expect(mocks.apiKey).toHaveBeenCalledTimes(1);
    expect(touched).not.toContain('reviewCode');
  });

  it('403 FORBIDDEN for a key without the assess scope, ', async () => {
    withKey(['reports']);
    expect(await refusal(await scan({ text: TEXT }, false, KEY_HEADERS))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(touched).not.toContain('reviewCode');
  });

  it('403 FORBIDDEN, before the body is read, for a key without the scope sending a page', async () => {
    withKey(['reports']);
    expect(await refusal(await scanAs({ url: 'https://example.com' }, KEY_HEADERS))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('403 FORBIDDEN for a key whose workspace is suspended', async () => {
    withKey(['assess'], WS_SUSPENDED);
    expect(await refusal(await scan({ text: TEXT }, false, KEY_HEADERS))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('the signed-out answer, not a refusal, for a session whose workspace is suspended', async () => {
    signedIn(WS_SUSPENDED);
    const res = await scan({ text: TEXT });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(quickScanSummarySchema.parse(body.data)).toEqual(body.data);
    expect(body.data).not.toHaveProperty('result');
    expect(touched).not.toContain('reviewCode');
  });

  it('401 UNAUTHORIZED for an API key that is not valid', async () => {
    expect(await refusal(await scan({ text: TEXT }, false, KEY_HEADERS))).toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('the signed-out answer when the session is gone by the time the guard looks', async () => {
    const base = createMockAuthSession();
    // `presentsAccount` sees a session; the guard's own lookup finds none.
    mocks.getSession
      .mockResolvedValueOnce({
        session: { ...base.session, userId: ALICE, activeOrgId: WS_A },
        user: { ...base.user, id: ALICE },
      })
      .mockResolvedValue(null);
    const res = await scan({ text: TEXT });
    expect(res.status).toBe(200);
    expect((await read(res)).data).toHaveProperty('caveat');
  });

  it('500, not the signed-out answer, when the session lookup fails', async () => {
    mocks.getSession.mockRejectedValue(new Error('session store down'));
    const res = await scan({ text: TEXT });
    expect(res.status).toBe(500);
  });
});

describe('POST /api/v1/scan refusals', () => {
  it('401 ACCOUNT_REQUIRED for a page to fetch (D14) or a file, before the schema', async () => {
    expect(await refusal(await scan({ url: 'https://example.com' }))).toMatchObject({
      status: 401,
      code: 'ACCOUNT_REQUIRED',
    });
    expect(
      await refusal(await scan({ text: TEXT, file: { name: 'a.txt', base64: 'aGk=' } }))
    ).toMatchObject({ status: 401, code: 'ACCOUNT_REQUIRED' });
    expect(touched).toEqual([]);
  });

  it('400 VALIDATION_ERROR for a body that is not JSON, has no text, or has an unknown key', async () => {
    expect((await refusal(await scan('{not json', true))).code).toBe('VALIDATION_ERROR');
    expect((await refusal(await scan({}))).code).toBe('VALIDATION_ERROR');
    expect((await refusal(await scan({ text: TEXT, wait: true }))).code).toBe('VALIDATION_ERROR');
  });

  it('400 CONTENT_EMPTY for text that is only whitespace', async () => {
    expect(await refusal(await scan({ text: '  \n\t ' }))).toMatchObject({
      status: 400,
      code: 'CONTENT_EMPTY',
    });
  });

  it('400 CONTEXT_INVALID naming each problem by path', async () => {
    const res = await scan({ text: TEXT, context: { contentType: 'haiku', role: 'cfoo' } });
    const { status, code, details } = await refusal(res);
    expect({ status, code }).toEqual({ status: 400, code: 'CONTEXT_INVALID' });
    expect(details?.issues).toEqual([
      { path: 'contentType', message: expect.any(String) },
      { path: 'role', message: expect.any(String) },
    ]);
  });

  it('400 CONTEXT_INVALID for culture with the culture module off', async () => {
    mockEnv.CULTURE_MODULE_ENABLED = false;
    const res = await scan({ text: TEXT, context: { culture: { reader: 'jp' } } });
    expect((await refusal(res)).code).toBe('CONTEXT_INVALID');
  });

  it('404 FRAMEWORK_NOT_FOUND and FRAMEWORK_VERSION_NOT_FOUND', async () => {
    expect(await refusal(await scan({ text: TEXT, framework: 'nope' }))).toMatchObject({
      status: 404,
      code: 'FRAMEWORK_NOT_FOUND',
    });
    expect(await refusal(await scan({ text: TEXT, version: '9.9.9' }))).toMatchObject({
      status: 404,
      code: 'FRAMEWORK_VERSION_NOT_FOUND',
    });
  });

  it('422 TEXT_TOO_LONG past the limit, counted in characters', async () => {
    // Emoji are two UTF-16 units each: within the schema's bound, over the limit.
    const long = '🙂'.repeat(MAX_CONTENT_CHARS + 1);
    expect(await refusal(await scan({ text: long }))).toMatchObject({
      status: 422,
      code: 'TEXT_TOO_LONG',
    });
  });
});

describe('the per-IP cap (lib/app/rate-limit.ts)', () => {
  it(`lets ${SCANS_PER_MINUTE} scans a minute through from one IP, then answers 429`, async () => {
    // tests/setup.ts bypasses rate limiting; run the dispatcher for real.
    vi.stubEnv('RATE_LIMIT_BYPASS', '');
    const { applyRateLimit } = await import('@/lib/security/rate-limit-middleware');
    const make = (ip: string) =>
      new NextRequest('http://localhost/api/v1/scan', {
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
      });

    for (let i = 0; i < SCANS_PER_MINUTE; i += 1) {
      expect(await applyRateLimit(make('192.0.2.10'))).toBeNull();
    }
    const blocked = await applyRateLimit(make('192.0.2.10'));
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get('X-RateLimit-Limit')).toBe(String(SCANS_PER_MINUTE));
    // Another IP has its own allowance.
    expect(await applyRateLimit(make('192.0.2.11'))).toBeNull();
    vi.unstubAllEnvs();
  });
});
