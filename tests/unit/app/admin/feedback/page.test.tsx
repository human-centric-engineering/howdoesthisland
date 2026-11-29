// @vitest-environment happy-dom

/**
 * Admin — the feedback inbox page (t-117): a thin shell over
 * `GET /api/v1/admin/feedback`, carrying the URL's filters to it. Only
 * `serverFetch` and the router are faked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/api/server-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/server-fetch')>()),
  serverFetch: vi.fn(),
}));
vi.mock('@/lib/logging', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/feedback',
}));

import FeedbackInboxPage from '@/app/admin/feedback/page';
import { filtersFrom, type SearchParams } from '@/components/app/admin/feedback/filters';
import { serverFetch } from '@/lib/api/server-fetch';
import { ServerLoadError } from '@/lib/api/server-load';
import { apiFailure, apiSuccess } from '@/tests/helpers/api';

const REPORT = {
  id: 'cmreport000000000000000001',
  kind: 'bug',
  message: 'The PDF button looks disabled on mobile.',
  summary: null,
  target: {
    review: { state: 'none' },
    section: null,
    item: null,
    rewrite: null,
    workspace: { id: 'cmorg000000000000000000001', name: 'Acme copy' },
  },
  contextAccess: false,
  conversationId: null,
  status: 'new',
  statusNote: null,
  statusChangedAt: null,
  canMarkCandidate: false,
  calibration: null,
  createdAt: '2026-11-28T10:00:00.000Z',
  version: '"v1"',
};

const EMPTY = { reports: [], truncated: false, frameworkVersions: [] };

const page = async (searchParams: SearchParams = {}) =>
  render(await FeedbackInboxPage({ searchParams: Promise.resolve(searchParams) }));

const fetched = () => vi.mocked(serverFetch).mock.calls[0]?.[0];

beforeEach(() => vi.clearAllMocks());

describe('FeedbackInboxPage', () => {
  it('renders the reports from the admin endpoint, with the filters', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ ...EMPTY, reports: [REPORT] }));
    await page();
    expect(fetched()).toBe('/api/v1/admin/feedback');
    expect(screen.getByRole('heading', { level: 1, name: /Feedback/ })).toBeInTheDocument();
    expect(screen.getByText('The PDF button looks disabled on mobile.')).toBeInTheDocument();
    expect(screen.getByRole('search', { name: 'Filter feedback' })).toBeInTheDocument();
  });

  it('carries the URL’s filters to the endpoint, and shows them chosen', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(EMPTY));
    await page({ kind: 'bug', status: ['triaged', 'ignored'], from: '2026-11-01', q: ' pdf ' });
    expect(fetched()).toBe('/api/v1/admin/feedback?kind=bug&status=triaged&from=2026-11-01&q=pdf');
    expect(screen.getByLabelText('Kind')).toHaveValue('bug');
    expect(screen.getByLabelText('Status')).toHaveValue('triaged');
    expect(screen.getByText('No report matches these filters.')).toBeInTheDocument();
  });

  it('throws to the error boundary when the load fails', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(500));
    await expect(FeedbackInboxPage({ searchParams: Promise.resolve({}) })).rejects.toBeInstanceOf(
      ServerLoadError
    );
  });

  it('refuses a body that is not the list, rather than rendering it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ ...EMPTY, reports: [{ id: 'x' }] }));
    await expect(FeedbackInboxPage({ searchParams: Promise.resolve({}) })).rejects.toThrow();
  });
});

describe('filtersFrom', () => {
  it('drops a filter the route would refuse, keeping the rest', () => {
    expect(
      filtersFrom({ kind: 'complaint', section: 'verdict', from: '28/11/2026', status: 'new' })
    ).toEqual({ section: 'verdict', status: 'new' });
  });

  it('drops a last day before the first, keeping the first', () => {
    expect(filtersFrom({ from: '2026-11-28', to: '2026-11-01' })).toEqual({ from: '2026-11-28' });
  });

  it('cuts a long search to what the route accepts, never through a character', () => {
    // The route counts UTF-16 units: an emoji is two, so fifty fit.
    expect(filtersFrom({ q: '😀'.repeat(80) })).toEqual({ q: '😀'.repeat(50) });
    expect(filtersFrom({ q: `a${'😀'.repeat(80)}` })).toEqual({ q: `a${'😀'.repeat(49)}` });
  });

  it('drops a day that does not exist, rather than failing the page', () => {
    expect(filtersFrom({ from: '2026-13-01', to: '2026-02-31', status: 'new' })).toEqual({
      status: 'new',
    });
  });

  it('ignores what is not a filter, and empty values', () => {
    expect(filtersFrom({ page: '2', kind: '', q: '   ' })).toEqual({});
  });
});
