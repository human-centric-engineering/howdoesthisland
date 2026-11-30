/**
 * The Insights read routes (t-122), through the real `withAdminAuth`, the
 * real service (`lib/app/insights/read.ts`) and figures over a mocked
 * database: a platform admin reads each section for a range; a signed-out
 * caller, a USER and an org admin or owner who is not a platform admin are
 * refused by every route before any read; each read runs as system, with its
 * reason logged; and no response carries a person, a workspace or any
 * content, however much of it a read returned.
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
    insightFact: { findMany: vi.fn() },
    insightCount: { findMany: vi.fn() },
    reviewCodeRedemption: { findMany: vi.fn() },
    org: { findMany: vi.fn() },
    frameworkVersion: { findMany: vi.fn() },
    feedbackReport: { groupBy: vi.fn() },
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

import { GET as activity } from '@/app/api/v1/admin/insights/activity/route';
import { GET as feedback } from '@/app/api/v1/admin/insights/feedback/route';
import { GET as friction } from '@/app/api/v1/admin/insights/friction/route';
import { GET as funnel } from '@/app/api/v1/admin/insights/funnel/route';
import { GET as lift } from '@/app/api/v1/admin/insights/lift/route';
import { GET as retention } from '@/app/api/v1/admin/insights/retention/route';
import {
  insightsActivitySchema,
  insightsFeedbackSchema,
  insightsFrictionSchema,
  insightsFunnelSchema,
  insightsLiftSchema,
  insightsRetentionSchema,
} from '@/lib/app/insights/wire';
import { prisma } from '@/lib/db/client';
import { createMockAuthSession } from '@/tests/helpers/auth';

const NOW = new Date('2026-11-30T15:00:00.000Z');
const ORG_ID = 'cmorg000000000000000000001';
const USER_ID = 'cmuser0000000000000000001';
const COPY = 'Buy now: the only landing page you will ever need.';
const REPLY = 'The judge thought the kairos was thin.';

const ROUTES = [
  ['activity', activity, insightsActivitySchema],
  ['funnel', funnel, insightsFunnelSchema],
  ['lift', lift, insightsLiftSchema],
  ['friction', friction, insightsFrictionSchema],
  ['retention', retention, insightsRetentionSchema],
  ['feedback', feedback, insightsFeedbackSchema],
] as const;

type Handler = (typeof ROUTES)[number][1];

const call = (handler: Handler, name: string, query = '') =>
  handler(
    new Request(`http://localhost/api/v1/admin/insights/${name}${query}`) as unknown as NextRequest
  );

function session(role: 'USER' | 'ADMIN') {
  const base = createMockAuthSession();
  return { session: { ...base.session, activeOrgId: null }, user: { ...base.user, role } };
}

/** Every read the service could make. */
const READS = [
  prisma.insightFact.findMany,
  prisma.insightCount.findMany,
  prisma.reviewCodeRedemption.findMany,
  prisma.org.findMany,
  prisma.frameworkVersion.findMany,
  prisma.feedbackReport.groupBy,
] as const;

/**
 * Rows as a careless read might return them: with a person, the copy, a
 * judge's reply and a feedback message beside the columns asked for. None
 * may reach a response.
 */
const leaky = {
  userId: USER_ID,
  text: COPY,
  reply: REPLY,
  message: COPY,
  summary: REPLY,
  name: 'Acme copy',
  email: 'writer@example.test',
};

const DAY = new Date('2026-11-29T10:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  mockGetSession.mockResolvedValue(session('ADMIN'));
  vi.mocked(prisma.aiApiKey.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.insightFact.findMany).mockResolvedValue([
    {
      ...leaky,
      orgId: ORG_ID,
      kind: 'REVIEW',
      occurredAt: DAY,
      status: 'COMPLETED',
      profile: 'full',
      setKind: null,
      via: 'APP',
      judgeFailures: 0,
      errorCode: null,
      frameworkVersionId: 'cmversion00000000000000001',
      overall: 60,
      baseOverall: 20,
      appeals: { ethos: 60 },
      baseAppeals: { ethos: 20 },
      coached: false,
    },
  ] as never);
  vi.mocked(prisma.insightCount.findMany).mockResolvedValue([
    { ...leaky, orgId: ORG_ID, day: DAY, metric: 'REPORT_OPENED', count: 6 },
  ] as never);
  vi.mocked(prisma.reviewCodeRedemption.findMany).mockResolvedValue([
    { ...leaky, createdAt: DAY },
  ] as never);
  vi.mocked(prisma.org.findMany).mockResolvedValue([
    { ...leaky, id: ORG_ID, createdAt: DAY },
  ] as never);
  vi.mocked(prisma.frameworkVersion.findMany).mockResolvedValue([
    { id: 'cmversion00000000000000001', version: '0.6.0', framework: { name: 'Persuasion' } },
  ] as never);
  vi.mocked(prisma.feedbackReport.groupBy).mockImplementation((async (args: { by: string[] }) => {
    const key = args.by[0];
    const value = { kind: 'REVIEW', status: 'NEW', section: 'verdict' }[key];
    return [{ ...leaky, [key]: value, _count: { _all: 6 } }];
  }) as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('who may call them', () => {
  it.each(ROUTES)('refuses %s with no session', async (name, handler) => {
    mockGetSession.mockResolvedValue(null);
    expect((await call(handler, name)).status).toBe(401);
    for (const read of READS) expect(read).not.toHaveBeenCalled();
  });

  it.each(ROUTES)('refuses %s to a USER, before any read', async (name, handler) => {
    mockGetSession.mockResolvedValue(session('USER'));
    expect((await call(handler, name)).status).toBe(403);
    for (const read of READS) expect(read).not.toHaveBeenCalled();
  });

  it.each(
    ROUTES.flatMap(([name, handler]) => [
      [name, 'ADMIN', ORG_ADMIN_ROLE, handler] as const,
      [name, 'OWNER', ORG_OWNER_ROLE, handler] as const,
    ])
  )(
    'refuses %s to a workspace %s who is not a platform admin',
    async (name, _label, role, handler) => {
      mockGetSession.mockResolvedValue(session('USER'));
      vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue({ role } as never);
      expect((await call(handler, name)).status).toBe(403);
      for (const read of READS) expect(read).not.toHaveBeenCalled();
    }
  );
});

describe('a platform admin', () => {
  it.each(ROUTES)(
    'reads %s as system, with its reason logged, and gets what the schema says',
    async (name, handler, schema) => {
      const res = await call(handler, name, '?from=2026-11-01&to=2026-11-30');
      expect(res.status).toBe(200);
      const { data } = (await res.json()) as { data: unknown };
      expect(schema.parse(data)).toEqual(data);
      expect(mockLog.info).toHaveBeenCalledWith('Entering system tenant scope', {
        reason: `app.insights: ${name}`,
      });
    }
  );

  it.each(ROUTES)(
    '%s carries no person, no workspace and no content, whatever a read returned',
    async (name, handler) => {
      const body = JSON.stringify(await (await call(handler, name)).json());
      for (const leaked of [USER_ID, ORG_ID, COPY, REPLY, 'Acme copy', 'writer@example.test']) {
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
      for (const key of [
        'userId',
        'orgId',
        'text',
        'reply',
        'message',
        'summary',
        'name',
        'email',
      ]) {
        expect(keys).not.toContain(key);
      }
    }
  );

  it.each(ROUTES)('%s asks the database for no person and no content', async (name, handler) => {
    await call(handler, name);
    const forbidden = ['userId', 'text', 'result', 'message', 'summary', 'name', 'email'];
    for (const read of READS) {
      // A framework's own name labels its version ("Persuasion 0.6.0"): no person's.
      const allowed = read === prisma.frameworkVersion.findMany ? ['name'] : [];
      for (const [args] of vi.mocked(read).mock.calls as unknown as [Record<string, unknown>][]) {
        const asked = JSON.stringify({ select: args.select, by: args.by });
        for (const column of forbidden.filter((c) => !allowed.includes(c))) {
          expect(asked).not.toContain(`"${column}"`);
        }
      }
    }
  });
});

describe('the range', () => {
  it('is the last 30 days, today included, by default', async () => {
    const res = await call(activity, 'activity');
    const { data } = (await res.json()) as { data: { range: unknown; days: unknown[] } };
    expect(data.range).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(data.days).toHaveLength(30);
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls[0][0]).toMatchObject({
      where: {
        occurredAt: {
          gte: new Date('2026-11-01T00:00:00.000Z'),
          lt: new Date('2026-12-01T00:00:00.000Z'),
        },
      },
    });
  });

  it.each([
    ['from', '?from=2024-01-01'],
    ['from', '?from=2026-12-01'],
    ['to', '?from=2026-11-30&to=2026-11-01'],
  ])('names %s as the bad field for %s', async (path, query) => {
    const res = await call(activity, 'activity', query);
    const { error } = (await res.json()) as { error: { details: { errors: { path: string }[] } } };
    expect(error.details.errors[0].path).toBe(path);
  });

  it('takes 366 days, both ends included', async () => {
    expect((await call(activity, 'activity', '?from=2025-12-01&to=2026-12-01')).status).toBe(200);
  });

  it.each([
    ['a range past 366 days', '?from=2025-11-30&to=2026-12-01'],
    ['a day that is not real', '?from=2026-13-01'],
    ['a last day before the first', '?from=2026-11-30&to=2026-11-01'],
    ['a first day after today, with no last day', '?from=2026-12-01'],
  ])('refuses %s, before any read, in the shape of a bad query param', async (_label, query) => {
    const res = await call(activity, 'activity', query);
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as {
      error: { code: string; details: { errors: { path: string; message: string }[] } };
    };
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details.errors[0]).toEqual({
      path: expect.any(String),
      message: expect.any(String),
    });
    expect(prisma.insightFact.findMany).not.toHaveBeenCalled();
  });
});

describe('what each read asks for', () => {
  it('leaves the install org out of the funnel and retention', async () => {
    await call(funnel, 'funnel');
    await call(retention, 'retention');
    for (const [args] of vi.mocked(prisma.org.findMany).mock.calls) {
      expect(args?.where).toMatchObject({ id: { not: 'install' } });
    }
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls.at(-1)?.[0]?.where).toMatchObject({
      orgId: { not: 'install' },
    });
  });

  it('reads the funnel’s facts for the workspaces made in the range only, and none when there are none', async () => {
    await call(funnel, 'funnel');
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls[0][0]?.where).toMatchObject({
      orgId: { in: [ORG_ID] },
    });
    vi.mocked(prisma.insightFact.findMany).mockClear();
    vi.mocked(prisma.org.findMany).mockResolvedValue([]);
    await call(funnel, 'funnel');
    expect(prisma.insightFact.findMany).not.toHaveBeenCalled();
  });

  it('reads retention over the whole weeks the range touches', async () => {
    // 2026-11-18 is a Wednesday; 2026-12-02 is in the week of Monday 2026-11-30.
    await call(retention, 'retention', '?from=2026-11-18&to=2026-12-02');
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls[0][0]?.where).toMatchObject({
      occurredAt: {
        gte: new Date('2026-11-16T00:00:00.000Z'),
        lt: new Date('2026-12-07T00:00:00.000Z'),
      },
    });
  });

  it('reads only comparisons with an original for the lift, and names their versions', async () => {
    const res = await call(lift, 'lift');
    expect(vi.mocked(prisma.insightFact.findMany).mock.calls[0][0]?.where).toMatchObject({
      kind: 'COMPARISON',
      baseOverall: { not: null },
    });
    const { data } = (await res.json()) as {
      data: { byVersion: { frameworkVersion: { label: string } }[] };
    };
    expect(data.byVersion[0].frameworkVersion.label).toBe('Persuasion 0.6.0');
  });

  it('counts only the kinds of fact each section reads, whatever a read returns', async () => {
    const row = { orgId: ORG_ID, occurredAt: DAY, status: 'COMPLETED' };
    vi.mocked(prisma.insightFact.findMany).mockResolvedValue([
      { ...row, kind: 'REVIEW', profile: 'full', setKind: null, via: 'APP' },
      { ...row, kind: 'REWRITE' },
      { ...row, kind: 'BATCH' },
      // A comparison whose drafts all failed moves no step.
      { ...row, kind: 'COMPARISON', overall: null },
    ] as never);
    const res = await call(activity, 'activity', '?from=2026-11-29&to=2026-11-29');
    const { data } = (await res.json()) as {
      data: { totals: { reviews: { full: unknown }; rewrites: unknown; batches: unknown } };
    };
    // The review read and the other-facts read each answered all three rows:
    // the review read counts every row as a review; the other read drops the REVIEW.
    expect(data.totals.rewrites).toBe('<5');
    expect(data.totals.batches).toBe('<5');
    const steps = (await (await call(funnel, 'funnel')).json()) as {
      data: { steps: { step: string; workspaces: unknown }[] };
    };
    // The review is one; the batch, with no item reported, is none; the rewrite
    // is the next step; the unscored comparison moves none.
    expect(steps.data.steps.map((s) => s.workspaces)).toEqual(['<5', '<5', 0, '<5', 0]);
  });

  it('names no version for a lift with none, and reads no versions with no comparisons', async () => {
    vi.mocked(prisma.insightFact.findMany).mockResolvedValue([
      { frameworkVersionId: null, overall: 60, baseOverall: 20, appeals: null, baseAppeals: null },
    ] as never);
    const res = await call(lift, 'lift');
    const { data } = (await res.json()) as { data: { byVersion: unknown[] } };
    expect(data.byVersion).toEqual([]);
    expect(prisma.frameworkVersion.findMany).not.toHaveBeenCalled();

    vi.mocked(prisma.insightFact.findMany).mockResolvedValue([]);
    await call(lift, 'lift');
    expect(prisma.frameworkVersion.findMany).not.toHaveBeenCalled();
  });

  it('answers a seeded population’s figures through the route', async () => {
    const res = await call(friction, 'friction', '?from=2026-11-29&to=2026-11-29');
    const { data } = (await res.json()) as { data: { reviews: { total: unknown } } };
    // One review fact is hidden; the six report opens are not friction.
    expect(data.reviews.total).toBe('<5');
    const opened = await call(activity, 'activity', '?from=2026-11-29&to=2026-11-29');
    const body = (await opened.json()) as { data: { totals: { reportsOpened: unknown } } };
    expect(body.data.totals.reportsOpened).toBe(6);
  });
});
