// @vitest-environment happy-dom

/**
 * Admin — what one feedback report is about (t-118): a thin shell over
 * `GET /api/v1/admin/feedback/{id}/context`. Only `serverFetch` is faked; the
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

const page = async (id = ID) =>
  await renderOnServer(await FeedbackContextPage({ params: Promise.resolve({ id }) }));

beforeEach(() => vi.clearAllMocks());

describe('FeedbackContextPage', () => {
  it('reads the report’s context from the admin endpoint and shows it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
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
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await page();
    const crumb = screen.getByTestId('breadcrumb');
    expect(crumb).toHaveAttribute('data-segment', ID);
    expect(crumb).toHaveAttribute('data-label', 'What it’s about');
  });

  it('encodes the id into the path it reads', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await page('a/b c');
    expect(vi.mocked(serverFetch).mock.calls[0]?.[0]).toBe(
      '/api/v1/admin/feedback/a%2Fb%20c/context'
    );
  });

  it('says why the team cannot see it, in the team’s words, when the writer has not agreed', async () => {
    vi.mocked(serverFetch).mockResolvedValue(
      apiSuccess({ state: 'refused', reason: 'not_granted' })
    );
    await page();
    expect(screen.getByRole('status')).toHaveTextContent(
      'The writer has not let the team see what this report is about.'
    );
  });

  it('is the not-found page when the report does not exist', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(404, 'NOT_FOUND'));
    // `notFound` is a no-op in the test setup; the real one throws, so the page never reaches
    // its parse. What matters is that a 404 asks for the not-found page.
    await expect(
      FeedbackContextPage({ params: Promise.resolve({ id: ID }) })
    ).rejects.toBeInstanceOf(ServerLoadError);
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('throws to the error boundary when the load fails', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(500));
    await expect(
      FeedbackContextPage({ params: Promise.resolve({ id: ID }) })
    ).rejects.toBeInstanceOf(ServerLoadError);
  });

  it('refuses an answer that is not a context, rather than rendering it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ state: 'refused', reason: 'bored' }));
    await expect(FeedbackContextPage({ params: Promise.resolve({ id: ID }) })).rejects.toThrow();
  });
});
