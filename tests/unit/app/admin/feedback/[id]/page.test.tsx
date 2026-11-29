// @vitest-environment happy-dom

/**
 * Admin — what one feedback report is about (t-118): a thin shell over
 * `GET /api/v1/admin/feedback/{id}/context`, with the calibration candidate
 * form (t-119) read from `GET /api/v1/admin/feedback/{id}`. Only `serverFetch` is faked; the
 * breadcrumb marker is stubbed so what it registers can be read.
 *
 * @see app/admin/feedback/[id]/page.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

vi.mock('@/lib/api/server-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/server-fetch')>()),
  serverFetch: vi.fn(),
}));
vi.mock('@/lib/logging', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/components/admin/breadcrumb-context', () => ({
  BreadcrumbLabel: ({ segment, label }: { segment: string; label: string }) => (
    <span data-testid="breadcrumb" data-segment={segment} data-label={label} />
  ),
}));

import FeedbackContextPage from '@/app/admin/feedback/[id]/page';
import { serverFetch } from '@/lib/api/server-fetch';
import { ServerLoadError } from '@/lib/api/server-load';
import { notFound } from 'next/navigation';
import { apiFailure, apiSuccess } from '@/tests/helpers/api';
import { renderOnServer } from '@/tests/unit/components/app/feedback/helpers';

const ID = 'cmreport000000000000000001';

const SHOWN = {
  state: 'shown',
  context: {
    about: { kind: 'bug', section: null, item: null },
    review: { state: 'none' },
    rewrite: { state: 'none' },
    conversation: {
      state: 'shown',
      turns: [{ from: 'writer', text: 'The button does nothing.', at: '2026-11-29T10:00:00.000Z' }],
    },
  },
};

/** The report as the inbox lists it: its review shared, and not a candidate. */
const REPORT = {
  id: ID,
  kind: 'review',
  message: 'The verdict missed the point.',
  summary: null,
  target: {
    review: { state: 'present', frameworkVersion: { id: 'cmv1', label: 'Persuasion 0.6.0' } },
    section: 'verdict',
    item: null,
    rewrite: null,
    workspace: { id: 'cmorg1', name: 'Acme copy' },
  },
  contextAccess: true,
  conversationId: null,
  status: 'new',
  statusNote: null,
  statusChangedAt: null,
  canMarkCandidate: true,
  calibration: null,
  createdAt: '2026-11-28T10:00:00.000Z',
  version: 'v1',
};

/** Answer the context read with `context`, and the report read with `report`. */
function answer(context: unknown, report: unknown = REPORT) {
  vi.mocked(serverFetch).mockImplementation(async (path: string) =>
    apiSuccess(path.endsWith('/context') ? context : report)
  );
}

const page = async (id = ID) =>
  await renderOnServer(await FeedbackContextPage({ params: Promise.resolve({ id }) }));

beforeEach(() => vi.clearAllMocks());

describe('FeedbackContextPage', () => {
  it('reads the report’s context from the admin endpoint and shows it', async () => {
    answer(SHOWN);
    await page();
    expect(vi.mocked(serverFetch).mock.calls[0]?.[0]).toBe(`/api/v1/admin/feedback/${ID}/context`);
    expect(
      screen.getByRole('heading', { level: 1, name: /What this report is about/ })
    ).toBeInTheDocument();
    expect(screen.getByText('The button does nothing.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the feedback inbox' })).toHaveAttribute(
      'href',
      '/admin/feedback'
    );
  });

  it('registers a label for the id in the breadcrumb, so the header does not show the id', async () => {
    answer(SHOWN);
    await page();
    const crumb = screen.getByTestId('breadcrumb');
    expect(crumb).toHaveAttribute('data-segment', ID);
    expect(crumb).toHaveAttribute('data-label', 'What it’s about');
  });

  it('encodes the id into the path it reads', async () => {
    answer(SHOWN);
    await page('a/b c');
    expect(vi.mocked(serverFetch).mock.calls[0]?.[0]).toBe(
      '/api/v1/admin/feedback/a%2Fb%20c/context'
    );
  });

  it('says why the team cannot see it, in the team’s words, when the writer has not agreed', async () => {
    answer({ state: 'refused', reason: 'not_granted' }, { ...REPORT, canMarkCandidate: false });
    await page();
    expect(screen.getByRole('status')).toHaveTextContent(
      'The writer has not let the team see what this report is about.'
    );
  });

  it('offers to mark it as a calibration candidate while the team can see the review', async () => {
    answer(SHOWN);
    await page();
    expect(vi.mocked(serverFetch).mock.calls.map((c) => c[0])).toContain(
      `/api/v1/admin/feedback/${ID}`
    );
    expect(
      screen.getByRole('heading', { level: 2, name: /Calibration candidate/ })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as a candidate' })).toBeInTheDocument();
  });

  it('offers no calibration form when the review is not shared and it is not a candidate', async () => {
    answer({ state: 'refused', reason: 'not_granted' }, { ...REPORT, canMarkCandidate: false });
    await page();
    expect(
      screen.queryByRole('heading', { name: /Calibration candidate/ })
    ).not.toBeInTheDocument();
  });

  it('says a candidate is no longer shared, and offers only to take the mark off', async () => {
    answer(
      { state: 'refused', reason: 'withdrawn' },
      {
        ...REPORT,
        contextAccess: false,
        canMarkCandidate: false,
        calibration: {
          note: 'Ethos should be mid.',
          markedAt: '2026-11-28T12:00:00.000Z',
          stillShared: false,
        },
      }
    );
    await page();
    expect(screen.getByText(/no longer shares this review/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark as a candidate|Save note/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove the mark' })).toBeInTheDocument();
  });

  it('is the not-found page when the report does not exist', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(404, 'NOT_FOUND'));
    // `notFound` is a no-op in the test setup; the real one throws, so the page never reaches
    // its parse. What matters is that a 404 asks for the not-found page.
    await expect(
      FeedbackContextPage({ params: Promise.resolve({ id: ID }) })
    ).rejects.toBeInstanceOf(ServerLoadError);
    // Both reads ask for it: the context and the report are read at once.
    expect(notFound).toHaveBeenCalled();
  });

  it('throws to the error boundary when the load fails', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(500));
    await expect(
      FeedbackContextPage({ params: Promise.resolve({ id: ID }) })
    ).rejects.toBeInstanceOf(ServerLoadError);
  });

  it('refuses an answer that is not a context, rather than rendering it', async () => {
    answer({ state: 'refused', reason: 'bored' });
    await expect(FeedbackContextPage({ params: Promise.resolve({ id: ID }) })).rejects.toThrow();
  });
});
