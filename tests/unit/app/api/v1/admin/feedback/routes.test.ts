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

vi.mock('@/lib/db/client', () => {
  const prisma: Record<string, unknown> = {
    orgMembership: { findUnique: vi.fn(), findMany: vi.fn() },
    aiApiKey: { findFirst: vi.fn(), update: vi.fn() },
    feedbackReport: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    frameworkVersion: { findMany: vi.fn() },
    org: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  // The status change's transaction runs on the same client.
  prisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});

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
import { inboxVersion } from '@/lib/app/feedback/admin';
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

/** What the team has written on a report, for its version (no calibration mark unless given). */
function written(status: string, statusNote: string | null = null) {
  return { status, statusNote, calibrationCandidate: false, calibrationNote: null };
}

const versionOf = (status: string, statusNote: string | null = null) =>
  inboxVersion(written(status, statusNote) as Parameters<typeof inboxVersion>[0]);

/** The version of a NEW report with no note: what the inbox listed for `row()`. */
const LOADED = versionOf('NEW');

const patch = (body: unknown, id = REPORT_ID, ifMatch: string | null = LOADED) =>
  PATCH(
    new Request(`http://localhost/api/v1/admin/feedback/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(ifMatch === null ? {} : { 'If-Match': ifMatch }),
      },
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
    namedReview: true,
    rewriteId: null,
    section: 'verdict',
    item: null,
    message: 'The verdict missed what the page is for.',
    summary: 'Expected it to read the page as a landing page.',
    conversationId: 'cmconv0000000000000000001',
    contextAccess: true,
    contextAccessChangedAt: SENT,
    status: 'NEW',
    statusNote: null,
    statusChangedAt: null,
    calibrationCandidate: false,
    calibrationNote: null,
    calibrationMarkedAt: null,
    createdAt: SENT,
    updatedAt: SENT,
    assessment: {
      status: 'COMPLETED',
      completedAt: SENT,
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
  // The writer is still a member of the workspace the report came from.
  vi.mocked(prisma.orgMembership.findMany).mockResolvedValue([
    { orgId: ORG_ID, userId: 'cmuser0000000000000000001' },
  ] as never);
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
    expect(db.update).not.toHaveBeenCalled();
  });

  it('refuses a USER, before any read or write', async () => {
    mockGetSession.mockResolvedValue(session('USER'));
    expect((await get()).status).toBe(403);
    expect((await patch({ status: 'triaged' })).status).toBe(403);
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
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
      expect(db.update).not.toHaveBeenCalled();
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
          contextAccess: true,
          conversationId: 'cmconv0000000000000000001',
          status: 'new',
          statusNote: null,
          statusChangedAt: null,
          canMarkCandidate: true,
          calibration: null,
          createdAt: SENT.toISOString(),
          version: LOADED,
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
    // And it asks for nothing of the review but whether it has its report
    // (t-119) and its framework version's name.
    expect(db.findMany.mock.calls[0]?.[0]?.include).toEqual({
      assessment: {
        select: {
          status: true,
          completedAt: true,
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
      // Named a review, which is gone, and had no conversation: nothing left to share.
      row({
        assessmentId: null,
        assessment: null,
        namedReview: true,
        conversationId: null,
        contextAccess: true,
      }),
      // Never named a review.
      row({
        id: 'cmreport000000000000000002',
        kind: 'BUG',
        assessmentId: null,
        assessment: null,
        namedReview: false,
        section: null,
        contextAccess: false,
        contextAccessChangedAt: null,
        workspaceId: null,
      }),
      // Review gone, conversation still there: the grant still reads as on.
      row({
        id: 'cmreport000000000000000003',
        assessmentId: null,
        assessment: null,
        namedReview: true,
        contextAccess: true,
      }),
    ] as never);

    const [gone, bug, withConversation] = (await (await get()).json()).data.reports;

    expect(gone.target.review).toEqual({ state: 'unavailable' });
    expect(gone.contextAccess).toBe(false);
    expect(bug.target.review).toEqual({ state: 'none' });
    expect(bug.target.workspace).toBeNull();
    expect(withConversation.target.review).toEqual({ state: 'unavailable' });
    expect(withConversation.contextAccess).toBe(true);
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

  it('lists only the calibration candidates when asked', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await get('?candidate=yes');

    expect(res.status).toBe(200);
    expect(db.findMany.mock.calls[0]?.[0]?.where).toEqual({ calibrationCandidate: true });
  });

  it('shows a candidate’s mark, and says once the writer no longer shares its review', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    const MARKED = new Date('2026-11-29T09:00:00.000Z');
    const mark = {
      calibrationCandidate: true,
      calibrationNote: 'Ethos should be mid, not low.',
      calibrationMarkedAt: MARKED,
    };
    db.findMany.mockResolvedValue([
      row(mark),
      // Withdrawn since it was marked.
      row({ id: 'cmreport000000000000000002', ...mark, contextAccess: false }),
      // The writer left the workspace since.
      row({ id: 'cmreport000000000000000003', ...mark, userId: 'cmuser0000000000000000002' }),
      // Not marked, and the review is gone.
      row({ id: 'cmreport000000000000000004', assessmentId: null, assessment: null }),
      // Shared, but the review is still being judged: no report to calibrate yet.
      row({
        id: 'cmreport000000000000000005',
        assessment: { ...row().assessment, status: 'RUNNING', completedAt: null },
      }),
    ] as never);

    const [shared, withdrawn, left, gone, running] = (await (await get()).json()).data.reports;

    expect(shared.calibration).toEqual({
      note: 'Ethos should be mid, not low.',
      markedAt: MARKED.toISOString(),
      stillShared: true,
    });
    expect(shared.canMarkCandidate).toBe(true);
    expect(withdrawn.calibration.stillShared).toBe(false);
    expect(withdrawn.canMarkCandidate).toBe(false);
    expect(left.calibration.stillShared).toBe(false);
    expect(left.canMarkCandidate).toBe(false);
    expect(gone.calibration).toBeNull();
    expect(gone.canMarkCandidate).toBe(false);
    expect(running.canMarkCandidate).toBe(false);
    // Membership is read once for the page, only for writers who granted access.
    expect(prisma.orgMembership.findMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.orgMembership.findMany).mock.calls[0]?.[0]?.where).toEqual({
      OR: [
        { orgId: ORG_ID, userId: 'cmuser0000000000000000001' },
        { orgId: ORG_ID, userId: 'cmuser0000000000000000002' },
        { orgId: ORG_ID, userId: 'cmuser0000000000000000001' },
        { orgId: ORG_ID, userId: 'cmuser0000000000000000001' },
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
    ['a month that does not exist', '?from=2026-13-01'],
    ['a day the month does not have', '?to=2026-02-31'],
    ['a last day before the first', '?from=2026-11-28&to=2026-11-01'],
    ['a search over 100 characters', `?q=${'a'.repeat(101)}`],
    ['a candidate filter that is not yes', '?candidate=no'],
  ])('refuses %s', async (_label, query) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    expect((await get(query)).status).toBe(400);
    expect(db.findMany).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/v1/admin/feedback/{id}', () => {
  beforeEach(() => {
    db.findUnique
      // Under the row lock: what the version is read from.
      .mockResolvedValueOnce(written('NEW') as never)
      // After the write: the report as the inbox shows it.
      .mockResolvedValueOnce(
        row({ status: 'TRIAGED', statusNote: 'Asked the judges', statusChangedAt: SENT }) as never
      );
    db.update.mockResolvedValue({} as never);
  });

  it('moves the status with a note under the row lock, dates the change and answers the report', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch({ status: 'triaged', note: '  Asked the judges  ' });

    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      id: REPORT_ID,
      status: 'triaged',
      statusNote: 'Asked the judges',
      statusChangedAt: SENT.toISOString(),
      version: versionOf('TRIAGED', 'Asked the judges'),
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledWith({
      where: { id: REPORT_ID },
      data: {
        status: 'TRIAGED',
        statusChangedAt: expect.any(Date),
        statusNote: 'Asked the judges',
      },
    });
  });

  it('keeps the note when none is given, and the date when the status is the same', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    await patch({ status: 'new' });

    expect(db.update.mock.calls[0]?.[0]?.data).toEqual({ status: 'NEW' });
  });

  it.each([
    ['null', null],
    ['empty', '   '],
  ])('clears the note when it is %s', async (_label, note) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    await patch({ status: 'new', note });

    expect(db.update.mock.calls[0]?.[0]?.data).toEqual({ status: 'NEW', statusNote: null });
  });

  it('lets any status follow any other', async () => {
    db.findUnique.mockReset();
    db.findUnique
      .mockResolvedValueOnce(written('WONT_DO') as never)
      .mockResolvedValueOnce(row({ status: 'NEW' }) as never);
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch({ status: 'new' }, REPORT_ID, versionOf('WONT_DO'));

    expect(res.status).toBe(200);
    expect(db.update.mock.calls[0]?.[0]?.data).toEqual({
      status: 'NEW',
      statusChangedAt: expect.any(Date),
    });
  });

  it('refuses a save from a page loaded before erasure scrubbed the note, writing nothing', async () => {
    db.findUnique.mockReset();
    // Loaded with the writer's name in the note; scrubbed since.
    const loaded = versionOf('TRIAGED', 'Replied to Alice Mercer');
    db.findUnique.mockResolvedValueOnce(written('TRIAGED', 'Replied to [removed]') as never);
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch(
      { status: 'actioned', note: 'Replied to Alice Mercer' },
      REPORT_ID,
      loaded
    );

    expect(res.status).toBe(412);
    expect((await res.json()).error.code).toBe('STALE_RECORD');
    expect(db.update).not.toHaveBeenCalled();
  });

  it.each([
    ['no If-Match', null],
    ['If-Match: *', '*'],
  ])('answers 428 for %s, reading nothing', async (_label, ifMatch) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await patch({ status: 'triaged' }, REPORT_ID, ifMatch)).status).toBe(428);
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('answers 404 for a report that is not there, writing nothing', async () => {
    db.findUnique.mockReset();
    db.findUnique.mockResolvedValue(null);
    mockGetSession.mockResolvedValue(session('ADMIN'));

    const res = await patch({ status: 'triaged' });

    expect(res.status).toBe(404);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('answers 404 for an id that cannot be a report’s, reading nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await patch({ status: 'triaged' }, 'x'.repeat(65))).status).toBe(404);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it('answers 404 for a report deleted once the write committed', async () => {
    db.findUnique.mockReset();
    db.findUnique.mockResolvedValueOnce(written('NEW') as never).mockResolvedValueOnce(null);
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
    expect(db.update).not.toHaveBeenCalled();
  });
});
