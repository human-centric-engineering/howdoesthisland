/**
 * GET /api/v1/admin/feedback/{id}/context (t-118), through the real
 * `withAdminAuth`: a platform admin reads what a report is about, a refusal
 * is an answer with its reason, and a USER, or a workspace admin or owner who
 * is not a platform admin, is refused before anything is read. The read is
 * logged by who, which report and which parts, never what they say.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/api/errors';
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

const mockReportContext = vi.hoisted(() => vi.fn());
vi.mock('@/lib/app/feedback/context', () => ({ reportContext: mockReportContext }));

import { GET } from '@/app/api/v1/admin/feedback/[id]/context/route';
import { prisma } from '@/lib/db/client';
import { createMockAuthSession } from '@/tests/helpers/auth';

const REPORT_ID = 'cmreport000000000000000001';
const ADMIN_ID = 'cmadmin0000000000000000001';

function session(role: 'USER' | 'ADMIN') {
  const base = createMockAuthSession();
  return {
    session: { ...base.session, activeOrgId: null },
    user: { ...base.user, id: role === 'ADMIN' ? ADMIN_ID : base.user.id, role },
  };
}

const get = (id = REPORT_ID) =>
  GET(
    new Request(`http://localhost/api/v1/admin/feedback/${id}/context`) as unknown as NextRequest,
    {
      params: Promise.resolve({ id }),
    }
  );

const SECRET_TURN = 'MY PRIVATE CONVERSATION TEXT';
const SECRET_REVIEW = 'THE REVIEW BODY COPY';

const shown = {
  state: 'shown',
  context: {
    about: { kind: 'review', section: 'verdict', item: null },
    review: { state: 'shown', assessment: { copy: SECRET_REVIEW }, model: null },
    rewrite: { state: 'none' },
    conversation: {
      state: 'shown',
      turns: [{ from: 'writer', text: SECRET_TURN, at: '2026-11-28T10:00:00.000Z' }],
    },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.aiApiKey.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue(null);
  mockReportContext.mockResolvedValue(shown);
});

describe('who may read it', () => {
  it('refuses a request with no session', async () => {
    mockGetSession.mockResolvedValue(null);

    expect((await get()).status).toBe(401);
    expect(mockReportContext).not.toHaveBeenCalled();
  });

  it('refuses a USER, reading nothing', async () => {
    mockGetSession.mockResolvedValue(session('USER'));

    expect((await get()).status).toBe(403);
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(mockLog.info).not.toHaveBeenCalled();
  });

  it.each([
    ['ADMIN', ORG_ADMIN_ROLE],
    ['OWNER', ORG_OWNER_ROLE],
  ])('refuses a workspace %s who is not a platform admin, reading nothing', async (_l, role) => {
    mockGetSession.mockResolvedValue(session('USER'));
    vi.mocked(prisma.orgMembership.findUnique).mockResolvedValue({ role } as never);

    expect((await get()).status).toBe(403);
    expect(mockReportContext).not.toHaveBeenCalled();
    expect(mockLog.info).not.toHaveBeenCalled();
  });
});

describe('what a platform admin gets', () => {
  beforeEach(() => mockGetSession.mockResolvedValue(session('ADMIN')));

  it('reads the report asked for, requiring the writer’s agreement and not narrowing by user', async () => {
    const res = await get();

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual(shown);
    expect(mockReportContext).toHaveBeenCalledTimes(1);
    expect(mockReportContext).toHaveBeenCalledWith(REPORT_ID, { requireGrant: true });
  });

  it.each(['not_granted', 'withdrawn', 'writer_left', 'writer_erased', 'nothing_left'])(
    'answers a refusal for %s as 200 with its reason',
    async (reason) => {
      mockReportContext.mockResolvedValue({ state: 'refused', reason });

      const res = await get();

      expect(res.status).toBe(200);
      expect((await res.json()).data).toEqual({ state: 'refused', reason });
    }
  );

  it('is 404 for a report that does not exist', async () => {
    mockReportContext.mockRejectedValue(new NotFoundError('Feedback not found'));

    expect((await get()).status).toBe(404);
  });

  it('is 404 for a malformed id, reading nothing', async () => {
    const res = await get('x'.repeat(65));

    expect(res.status).toBe(404);
    expect(mockReportContext).not.toHaveBeenCalled();
  });
});

describe('the log line', () => {
  beforeEach(() => mockGetSession.mockResolvedValue(session('ADMIN')));

  it('names the admin, the report and each part’s state, never what they say', async () => {
    await get();

    expect(mockLog.info).toHaveBeenCalledWith('Feedback context read', {
      adminUserId: ADMIN_ID,
      reportId: REPORT_ID,
      review: 'shown',
      rewrite: 'none',
      conversation: 'shown',
    });
    const logged = JSON.stringify(mockLog.info.mock.calls);
    expect(logged).not.toContain(SECRET_TURN);
    expect(logged).not.toContain(SECRET_REVIEW);
  });

  it('logs the reason when the read is refused', async () => {
    mockReportContext.mockResolvedValue({ state: 'refused', reason: 'withdrawn' });

    await get();

    expect(mockLog.info).toHaveBeenCalledWith('Feedback context read', {
      adminUserId: ADMIN_ID,
      reportId: REPORT_ID,
      refused: 'withdrawn',
    });
  });
});
