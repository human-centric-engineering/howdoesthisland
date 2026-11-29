/**
 * Marking a feedback report as a calibration candidate (t-119), through the
 * real `withAdminAuth` and the real service (`lib/app/feedback/admin.ts`)
 * over a mocked database. What the team can see of the report is
 * `reportContext`'s answer (tested in `context.test.ts`), mocked here so each
 * case can say it.
 *
 * - a platform admin marks a report whose review the team can see, with a
 *   note, changes the note, and takes the mark off;
 * - a report whose review the team cannot see is refused (409), writing
 *   nothing, and so is a grant withdrawn between the check and the write;
 * - taking a mark off needs no access, so a withdrawn one can be cleared;
 * - nothing of the review is stored: only the mark, the note and the date;
 * - a USER, a stale page and a missing If-Match are refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'single' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const mockGetSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/config', () => ({ auth: { api: { getSession: mockGetSession } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));

vi.mock('@/lib/db/client', () => {
  const prisma: Record<string, unknown> = {
    orgMembership: { findUnique: vi.fn(), findMany: vi.fn() },
    aiApiKey: { findFirst: vi.fn(), update: vi.fn() },
    feedbackReport: { findUnique: vi.fn(), update: vi.fn() },
    org: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  prisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});

const mockReportContext = vi.hoisted(() => vi.fn());
vi.mock('@/lib/app/feedback/context', () => ({ reportContext: mockReportContext }));

const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));
vi.mock('@/lib/api/context', () => ({ getRouteLogger: vi.fn(async () => mockLog) }));
vi.mock('@/lib/logging', () => ({ logger: mockLog }));

import { DELETE, PUT } from '@/app/api/v1/admin/feedback/[id]/calibration/route';
import { GET } from '@/app/api/v1/admin/feedback/[id]/route';
import { inboxVersion } from '@/lib/app/feedback/admin';
import { prisma } from '@/lib/db/client';
import { createMockAuthSession } from '@/tests/helpers/auth';

const REPORT_ID = 'cmreport000000000000000001';
const ORG_ID = 'cmorg000000000000000000001';
const USER_ID = 'cmuser0000000000000000001';
const SENT = new Date('2026-11-28T10:00:00.000Z');
const MARKED = new Date('2026-11-28T12:00:00.000Z');
const NOTE = 'Ethos should be mid, not low: the credentials are in paragraph 2.';

/** What the review said, as the context read returns it. Must never be stored. */
const REVIEW_TEXT = 'THE WRITER’S COPY AND THE REVIEW’S VERDICT';

function session(role: 'USER' | 'ADMIN') {
  const base = createMockAuthSession();
  return { session: { ...base.session, activeOrgId: null }, user: { ...base.user, role } };
}

/** A stored report about a review the writer lets the team see. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: REPORT_ID,
    userId: USER_ID,
    workspaceId: ORG_ID,
    kind: 'REVIEW',
    assessmentId: 'cmassess000000000000000001',
    namedReview: true,
    rewriteId: null,
    section: 'verdict',
    item: null,
    message: 'The verdict missed what the page is for.',
    summary: null,
    conversationId: null,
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
      frameworkVersion: {
        id: 'cmversion00000000000000001',
        version: '0.6.0',
        framework: { name: 'Persuasion' },
      },
    },
    ...overrides,
  };
}

const versionOf = (r: ReturnType<typeof row>) =>
  inboxVersion(r as unknown as Parameters<typeof inboxVersion>[0]);

/** What `reportContext` answers when the team can see the review. */
const SHOWN = {
  state: 'shown',
  context: {
    about: { kind: 'review', section: 'verdict', item: null },
    review: { state: 'shown', assessment: { verdict: REVIEW_TEXT, copy: REVIEW_TEXT } },
    rewrite: { state: 'none' },
    conversation: { state: 'none' },
  },
};

function request(method: 'PUT' | 'DELETE', body?: unknown, ifMatch: string | null = null) {
  return new Request(`http://localhost/api/v1/admin/feedback/${REPORT_ID}/calibration`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(ifMatch === null ? {} : { 'If-Match': ifMatch }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as unknown as NextRequest;
}

const ctx = (id = REPORT_ID) => ({ params: Promise.resolve({ id }) });

const put = (body: unknown, ifMatch: string | null = versionOf(row())) =>
  PUT(request('PUT', body, ifMatch), ctx());
const del = (ifMatch: string | null) => DELETE(request('DELETE', undefined, ifMatch), ctx());

const db = vi.mocked(prisma.feedbackReport);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.aiApiKey.findFirst).mockResolvedValue(null);
  // The writer is still a member: what the lock-time check reads.
  vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue({ id: 'cmmember1' } as never);
  vi.mocked(prisma.orgMembership.findMany).mockResolvedValue([
    { orgId: ORG_ID, userId: USER_ID },
  ] as never);
  vi.mocked(prisma.org.findMany).mockResolvedValue([{ id: ORG_ID, name: 'Acme copy' }] as never);
  mockReportContext.mockResolvedValue(SHOWN);
  db.update.mockResolvedValue({} as never);
});

describe('PUT /api/v1/admin/feedback/{id}/calibration', () => {
  it('marks a report whose review the team can see, with the note, under the row lock', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    const marked = row({
      calibrationCandidate: true,
      calibrationNote: NOTE,
      calibrationMarkedAt: MARKED,
    });
    db.findUnique.mockResolvedValueOnce(row() as never).mockResolvedValueOnce(marked as never);

    const res = await put({ note: `  ${NOTE}  ` });

    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      id: REPORT_ID,
      canMarkCandidate: true,
      calibration: { note: NOTE, markedAt: MARKED.toISOString(), stillShared: true },
      version: versionOf(marked),
    });
    // The rule the team's view applies, with the writer's agreement required.
    expect(mockReportContext).toHaveBeenCalledWith(REPORT_ID, { requireGrant: true });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledWith({
      where: { id: REPORT_ID },
      data: {
        calibrationCandidate: true,
        calibrationNote: NOTE,
        calibrationMarkedAt: expect.any(Date),
      },
    });
  });

  it('stores nothing of the review: only the mark, the note and the date', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(row() as never).mockResolvedValueOnce(
      row({
        calibrationCandidate: true,
        calibrationNote: NOTE,
        calibrationMarkedAt: MARKED,
      }) as never
    );

    await put({ note: NOTE });

    const data = db.update.mock.calls[0]?.[0]?.data ?? {};
    expect(Object.keys(data).sort()).toEqual([
      'calibrationCandidate',
      'calibrationMarkedAt',
      'calibrationNote',
    ]);
    expect(JSON.stringify(data)).not.toContain(REVIEW_TEXT);
  });

  it('changes the note on a candidate and keeps the date it was marked', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    const marked = row({
      calibrationCandidate: true,
      calibrationNote: 'Ethos is wrong.',
      calibrationMarkedAt: MARKED,
    });
    db.findUnique
      .mockResolvedValueOnce(marked as never)
      .mockResolvedValueOnce({ ...marked, calibrationNote: NOTE } as never);

    const res = await put({ note: NOTE }, versionOf(marked));

    expect(res.status).toBe(200);
    expect(db.update.mock.calls[0]?.[0]?.data).toEqual({
      calibrationCandidate: true,
      calibrationNote: NOTE,
    });
  });

  it.each([
    ['never granted', { state: 'refused', reason: 'not_granted' }],
    ['withdrawn', { state: 'refused', reason: 'withdrawn' }],
    ['the writer left the workspace', { state: 'refused', reason: 'writer_left' }],
    ['the writer was erased', { state: 'refused', reason: 'writer_erased' }],
    [
      'the review is gone, the conversation still shared',
      {
        state: 'shown',
        context: {
          ...SHOWN.context,
          review: { state: 'unavailable' },
          conversation: { state: 'shown', turns: [] },
        },
      },
    ],
    [
      'the review has no report yet',
      { state: 'shown', context: { ...SHOWN.context, review: { state: 'not_ready' } } },
    ],
  ])(
    'refuses a report whose review the team cannot see (%s), writing nothing',
    async (_label, answer) => {
      mockGetSession.mockResolvedValue(session('ADMIN'));
      mockReportContext.mockResolvedValue(answer);

      const res = await put({ note: NOTE });

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe('REVIEW_NOT_SHARED');
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    }
  );

  it('refuses a grant withdrawn between the check and the write, writing nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    // Seen as shared, then withdrawn by the writer before the row lock.
    const withdrawn = row({ contextAccess: false });
    db.findUnique.mockResolvedValueOnce(withdrawn as never);

    const res = await put({ note: NOTE }, versionOf(withdrawn));

    expect(res.status).toBe(409);
    expect(db.update).not.toHaveBeenCalled();
  });

  it.each([
    ['the review was deleted', { assessmentId: null }],
    ['the writer was erased', { userId: null }],
    ['the workspace was deleted', { workspaceId: null }],
  ])(
    'refuses when %s between the check and the write, writing nothing',
    async (_label, overrides) => {
      mockGetSession.mockResolvedValue(session('ADMIN'));
      const changed = row(overrides);
      db.findUnique.mockResolvedValueOnce(changed as never);

      const res = await put({ note: NOTE }, versionOf(changed));

      expect(res.status).toBe(409);
      expect(db.update).not.toHaveBeenCalled();
    }
  );

  it('refuses when the writer left the workspace between the check and the write', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(row() as never);
    vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue(null);

    const res = await put({ note: NOTE });

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.orgMembership.findUnique).mock.calls.at(-1)?.[0]).toEqual({
      where: { orgId_userId: { orgId: ORG_ID, userId: USER_ID } },
      select: { id: true },
    });
    expect(db.update).not.toHaveBeenCalled();
  });

  it('refuses a save from a page that has fallen behind, writing nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(row({ statusNote: 'Moved on' }) as never);

    const res = await put({ note: NOTE });

    expect(res.status).toBe(412);
    expect(db.update).not.toHaveBeenCalled();
  });

  it.each([
    ['no note', {}],
    ['an empty note', { note: '   ' }],
    ['a note over 1000 characters', { note: 'a'.repeat(1001) }],
    ['a field it does not take', { note: NOTE, review: REVIEW_TEXT }],
  ])('refuses %s, writing nothing', async (_label, body) => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await put(body)).status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('answers 428 with no If-Match, reading nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));

    expect((await put({ note: NOTE }, null)).status).toBe(428);
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('refuses a USER before any read', async () => {
    mockGetSession.mockResolvedValue(session('USER'));

    expect((await put({ note: NOTE })).status).toBe(403);
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/v1/admin/feedback/{id}/calibration', () => {
  it('takes the mark and its note off, even once the writer no longer shares the review', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    mockReportContext.mockResolvedValue({ state: 'refused', reason: 'withdrawn' });
    const marked = row({
      contextAccess: false,
      calibrationCandidate: true,
      calibrationNote: NOTE,
      calibrationMarkedAt: MARKED,
    });
    db.findUnique
      .mockResolvedValueOnce(marked as never)
      .mockResolvedValueOnce(row({ contextAccess: false }) as never);

    const res = await del(versionOf(marked));

    expect(res.status).toBe(200);
    expect((await res.json()).data.calibration).toBeNull();
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(db.update).toHaveBeenCalledWith({
      where: { id: REPORT_ID },
      data: { calibrationCandidate: false, calibrationNote: null, calibrationMarkedAt: null },
    });
  });

  it('refuses a stale page, and answers 428 with no If-Match', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(
      row({
        calibrationCandidate: true,
        calibrationNote: NOTE,
        calibrationMarkedAt: MARKED,
      }) as never
    );

    expect((await del(versionOf(row()))).status).toBe(412);
    expect((await del(null)).status).toBe(428);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('refuses a USER before any read', async () => {
    mockGetSession.mockResolvedValue(session('USER'));

    expect((await del(versionOf(row()))).status).toBe(403);
    expect(db.findUnique).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/admin/feedback/{id}', () => {
  it('answers the report as the inbox lists it', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(row() as never);

    const res = await GET(
      new Request(`http://localhost/api/v1/admin/feedback/${REPORT_ID}`) as unknown as NextRequest,
      ctx()
    );

    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      id: REPORT_ID,
      canMarkCandidate: true,
      calibration: null,
      version: versionOf(row()),
    });
  });

  it('answers 404 for a report that is not there', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    db.findUnique.mockResolvedValueOnce(null);

    const res = await GET(
      new Request(`http://localhost/api/v1/admin/feedback/${REPORT_ID}`) as unknown as NextRequest,
      ctx()
    );

    expect(res.status).toBe(404);
  });
});

describe('an id that cannot be a report’s', () => {
  it('answers 404 on every route, reading nothing', async () => {
    mockGetSession.mockResolvedValue(session('ADMIN'));
    const bad = 'x'.repeat(65);
    const req = (method: string) =>
      new Request(`http://localhost/api/v1/admin/feedback/${bad}/calibration`, {
        method,
        headers: { 'Content-Type': 'application/json', 'If-Match': versionOf(row()) },
        ...(method === 'PUT' ? { body: JSON.stringify({ note: NOTE }) } : {}),
      }) as unknown as NextRequest;

    expect((await PUT(req('PUT'), ctx(bad))).status).toBe(404);
    expect((await DELETE(req('DELETE'), ctx(bad))).status).toBe(404);
    expect((await GET(req('GET'), ctx(bad))).status).toBe(404);
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(db.findUnique).not.toHaveBeenCalled();
  });
});
