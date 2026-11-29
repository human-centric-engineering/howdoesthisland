/**
 * The feedback inbox routes (t-117), through the real `withAdminAuth` and the
 * real service (`lib/app/feedback/admin.ts`) over a mocked database: a
 * platform admin lists, filters and moves a status; a USER and an org admin
 * who is not a platform admin are refused before any read or write; and the
 * list never carries the review's content, however much of it a read
 * returned.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { ORG_ADMIN_ROLE, ORG_OWNER_ROLE } from '@/lib/tenancy/roles';

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'single' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const mockGetSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mockGetSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));

vi.mock('@/lib/db/client', () => ({
  prisma: {
    orgMembership: { findUnique: vi.fn() },
    aiApiKey: { findFirst: vi.fn(), update: vi.fn() },
    feedbackReport: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    frameworkVersion: { findMany: vi.fn() },
    org: { findMany: vi.fn() },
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

import { GET } from '@/app/api/v1/admin/feedback/route';
import { PATCH } from '@/app/api/v1/admin/feedback/[id]/route';
import { adminPageTierOf, reachesAdminPage } from '@/lib/auth/admin-tier';
import { namedTierAdminPages, orgTierAdminPages } from '@/lib/auth/org-tier-admin-pages';
import { prisma } from '@/lib/db/client';
import { createMockAuthSession } from '@/tests/helpers/auth';

const REPORT_ID = 'cmreport000000000000000001';
const VERSION_ID = 'cmversion00000000000000001';
const ORG_ID = 'cmorg000000000000000000001';

function session(role: 'USER' | 'ADMIN') {
  const base = createMockAuthSession();
  return { session: { ...base.session, activeOrgId: null }, user: { ...base.user, role } };
}

const get = (query = '') =>
  GET(new Request(`http://localhost/api/v1/admin/feedback${query}`) as unknown as NextRequest);

const patch = (body: unknown, id = REPORT_ID) =>
  PATCH(
    new Request(`http://localhost/api/v1/admin/feedback/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id }) }
  );

const SENT = new Date('2026-11-28T10:00:00.000Z');

/** A stored report about a review, as the read returns it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: REPORT_ID,
    userId: 'cmuser0000000000000000001',
    workspaceId: ORG_ID,
    kind: 'REVIEW',
    assessmentId: 'cmassess000000000000000001',
    rewriteId: null,
    section: 'verdict',
    item: null,
    message: 'The verdict missed what the page is for.',
    summary: 'Expected it to read the page as a landing page.',
    conversationId: 'cmconv0000000000000000001',
    reviewAccess: true,
    reviewAccessChangedAt: SENT,
    status: 'NEW',
    statusNote: null,
    statusChangedAt: null,
    createdAt: SENT,
    updatedAt: SENT,
    assessment: {
      frameworkVersion: { id: VERSION_ID, version: '0.6.0', framework: { name: 'Persuasion' } },
    },
    ...overrides,
  };
}

const db = vi.mocked(prisma.feedbackReport);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.aiApiKey.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue(null);
  db.findMany.mockResolvedValue([row()] as never);
  vi.mocked(prisma.frameworkVersion.findMany).mockResolvedValue([
    { id: VERSION_ID, version: '0.6.0', framework: { name: 'Persuasion' } },
  ] as never);
  vi.mocked(prisma.org.findMany).mockResolvedValue([{ id: ORG_ID, name: 'Acme copy' }] as never);
});

describe('who may call them', () => {
  it('refuses a request with no session', async () => {
    mockGetSession.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect((await patch({ status: 'triaged' })).status).toBe(401);
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a USER, before any read or write', async () => {
    mockGetSession.mockResolvedValue(session('USER'));
    expect((await get()).status).toBe(403);
    expect((await patch({ status: 'triaged' })).status).toBe(403);
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['ADMIN', ORG_ADMIN_ROLE],
    ['OWNER', ORG_OWNER_ROLE],
  ])(
    'refuses a workspace %s who is not a platform admin, so no workspace reads every writer’s feedback',
    async (_label, role) => {
      mockGetSession.mockResolvedValue(session('USER'));
      vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue({ role } as never);
      expect((await get()).status).toBe(403);
      expect((await patch({ status: 'triaged' })).status).toBe(403);
      expect(db.findMany).not.toHaveBeenCalled();
      expect(db.findUnique).not.toHaveBeenCalled();
      expect(db.updateMany).not.toHaveBeenCalled();
    }
  );

  it('keeps the page from anyone but a platform admin', () => {
    const tier = adminPageTierOf('/admin/feedback', orgTierAdminPages(), namedTierAdminPages());
    expect(tier).toBeNull();
    expect(reachesAdminPage({ tiers: ['org'], landing: null }, '/admin/feedback', tier)).toBe(
      false
    );
    expect(reachesAdminPage('platform', '/admin/feedback', tier)).toBe(true);
  });
});

describe('GET /api/v1/admin/feedback', () => {
  it('lists every report with what it is about, the workspace by name and the framework versions', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await get();

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      reports: [
        {
          id: REPORT_ID,
          kind: 'review',
          message: 'The verdict missed what the page is for.',
          summary: 'Expected it to read the page as a landing page.',
          target: {
            review: {
              state: 'present',
              frameworkVersion: { id: VERSION_ID, label: 'Persuasion 0.6.0' },
            },
            section: 'verdict',
            item: null,
            rewrite: null,
            workspace: { id: ORG_ID, name: 'Acme copy' },
          },
          reviewAccess: true,
          conversationId: 'cmconv0000000000000000001',
          status: 'new',
          statusNote: null,
          statusChangedAt: null,
          createdAt: SENT.toISOString(),
        },
      ],
      truncated: false,
      frameworkVersions: [{ id: VERSION_ID, label: 'Persuasion 0.6.0' }],
    });
    // Every writer's: no user narrows the read.
    expect(db.findMany.mock.calls[0]?.[0]?.where).toEqual({});
  });

  it('never includes the review’s content, even when the read returns it', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    const leaked = 'THE REVIEW SAID THIS';
    db.findMany.mockResolvedValue([
      row({
        assessment: {
          result: { verdict: leaked },
          content: { text: leaked },
          frameworkVersion: {
            id: VERSION_ID,
            version: '0.6.0',
            framework: { name: 'Persuasion' },
            sourceDocument: leaked,
          },
        },
      }),
    ] as never);

    const res = await get();

    expect(JSON.stringify(await res.json())).not.toContain(leaked);
    // And it asks for nothing of the review but its framework version's name.
    expect(db.findMany.mock.calls[0]?.[0]?.include).toEqual({
      assessment: {
        select: {
          frameworkVersion: {
            select: { id: true, version: true, framework: { select: { name: true } } },
          },
        },
      },
    });
  });

  it('marks a review since deleted as no longer available, and its grant as off', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findMany.mockResolvedValue([
      row({ assessmentId: null, assessment: null, reviewAccess: true }),
      row({
        id: 'cmreport000000000000000002',
        kind: 'BUG',
        assessmentId: null,
        assessment: null,
        section: null,
        reviewAccess: false,
        reviewAccessChangedAt: null,
        workspaceId: null,
      }),
    ] as never);

    const [gone, bug] = (await (await get()).json()).data.reports;

    expect(gone.target.review).toEqual({ state: 'unavailable' });
    expect(gone.reviewAccess).toBe(false);
    expect(bug.target.review).toEqual({ state: 'none' });
    expect(bug.target.workspace).toBeNull();
  });

  it('passes every filter through to the read', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await get(
      `?kind=rewrite&status=triaged&frameworkVersionId=${VERSION_ID}&section=recommendations&from=2026-11-01&to=2026-11-28&q=50%25_off`
    );

    expect(res.status).toBe(200);
    expect(db.findMany.mock.calls[0]?.[0]?.where).toEqual({
      kind: 'REWRITE',
      status: 'TRIAGED',
      section: 'recommendations',
      assessment: { frameworkVersionId: VERSION_ID },
      createdAt: {
        gte: new Date('2026-11-01T00:00:00.000Z'),
        // The last day is included: up to the start of the next.
        lt: new Date('2026-11-29T00:00:00.000Z'),
      },
      // LIKE's wildcards are taken literally.
      OR: [
        { message: { contains: '50\\%\\_off', mode: 'insensitive' } },
        { summary: { contains: '50\\%\\_off', mode: 'insensitive' } },
      ],
    });
  });

  it('says when more reports match than it lists', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findMany.mockResolvedValue(
      Array.from({ length: 201 }, (_, i) =>
        row({ id: `cmreport${String(i).padStart(17, '0')}` })
      ) as never
    );

    const { data } = await (await get()).json();

    expect(db.findMany.mock.calls[0]?.[0]?.take).toBe(201);
    expect(data.reports).toHaveLength(200);
    expect(data.truncated).toBe(true);
  });

  it.each([
    ['an unknown kind', '?kind=complaint'],
    ['an unknown section', '?section=everything'],
    ['a day that is not a day', '?from=28/11/2026'],
    ['a last day before the first', '?from=2026-11-28&to=2026-11-01'],
    ['a search over 100 characters', `?q=${'a'.repeat(101)}`],
  ])('refuses %s', async (_label, query) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    expect((await get(query)).status).toBe(400);
    expect(db.findMany).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/v1/admin/feedback/{id}', () => {
  beforeEach(() => {
    db.findUnique
      .mockResolvedValueOnce({ status: 'NEW' } as never)
      .mockResolvedValueOnce(
        row({ status: 'TRIAGED', statusNote: 'Asked the judges', statusChangedAt: SENT }) as never
      );
    db.updateMany.mockResolvedValue({ count: 1 });
  });

  it('moves the status with a note, dates the change and answers the report', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch({ status: 'triaged', note: '  Asked the judges  ' });

    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data).toMatchObject({
      id: REPORT_ID,
      status: 'triaged',
      statusNote: 'Asked the judges',
      statusChangedAt: SENT.toISOString(),
    });
    const update = db.updateMany.mock.calls[0]?.[0];
    expect(update?.where).toEqual({ id: REPORT_ID });
    expect(update?.data).toEqual({
      status: 'TRIAGED',
      statusChangedAt: expect.any(Date),
      statusNote: 'Asked the judges',
    });
  });

  it('keeps the note when none is given, and the date when the status is the same', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    await patch({ status: 'new' });

    expect(db.updateMany.mock.calls[0]?.[0]?.data).toEqual({ status: 'NEW' });
  });

  it.each([
    ['null', null],
    ['empty', '   '],
  ])('clears the note when it is %s', async (_label, note) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    await patch({ status: 'new', note });

    expect(db.updateMany.mock.calls[0]?.[0]?.data).toEqual({ status: 'NEW', statusNote: null });
  });

  it('lets any status follow any other', async () => {
    db.findUnique.mockReset();
    db.findUnique
      .mockResolvedValueOnce({ status: 'WONT_DO' } as never)
      .mockResolvedValueOnce(row({ status: 'NEW' }) as never);
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await patch({ status: 'new' })).status).toBe(200);
    expect(db.updateMany.mock.calls[0]?.[0]?.data).toEqual({
      status: 'NEW',
      statusChangedAt: expect.any(Date),
    });
  });

  it('answers 404 for a report that is not there, writing nothing', async () => {
    db.findUnique.mockReset();
    db.findUnique.mockResolvedValue(null);
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch({ status: 'triaged' });

    expect(res.status).toBe(404);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it('answers 404 for an id that cannot be a report’s, reading nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await patch({ status: 'triaged' }, 'x'.repeat(65))).status).toBe(404);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it('answers 404 for a report deleted between the read and the write', async () => {
    db.updateMany.mockResolvedValue({ count: 0 });
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await patch({ status: 'triaged' })).status).toBe(404);
  });

  it.each([
    ['an unknown status', { status: 'closed' }],
    ['a note over 1000 characters', { status: 'triaged', note: 'a'.repeat(1001) }],
    ['a field it does not take', { status: 'triaged', message: 'rewritten' }],
    ['no status', { note: 'just a note' }],
  ])('refuses %s, writing nothing', async (_label, body) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    expect((await patch(body)).status).toBe(400);
    expect(db.updateMany).not.toHaveBeenCalled();
  });
});
