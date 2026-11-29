// @vitest-environment happy-dom

/**
 * What the team sees of a report the writer sent (t-118): a thin shell over
 * `GET /api/v1/feedback/{id}/context`, opened from Your feedback.
 *
 * @see app/(protected)/settings/feedback/[id]/shared/page.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

const requireAuth = vi.fn();
vi.mock('@/lib/auth/utils', () => ({ requireAuth: () => requireAuth() }));
vi.mock('@/lib/api/server-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/server-fetch')>()),
  serverFetch: vi.fn(),
}));
vi.mock('@/lib/logging', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import SharedFeedbackPage from '@/app/(protected)/settings/feedback/[id]/shared/page';
import { serverFetch } from '@/lib/api/server-fetch';
import { notFound } from 'next/navigation';
import { ServerLoadError } from '@/lib/api/server-load';
import { apiFailure, apiSuccess } from '@/tests/helpers/api';
import { renderOnServer } from '@/tests/unit/components/app/feedback/helpers';

const SHOWN = {
  state: 'shown',
  context: {
    about: { kind: 'request', section: null, item: null },
    review: { state: 'none' },
    rewrite: { state: 'none' },
    conversation: {
      state: 'shown',
      turns: [{ from: 'writer', text: 'Export to Word, please.', at: '2026-11-29T10:00:00.000Z' }],
    },
  },
};

const open = (id = 'fb_1') => SharedFeedbackPage({ params: Promise.resolve({ id }) });

beforeEach(() => vi.clearAllMocks());

describe('SharedFeedbackPage', () => {
  it('needs a signed-in writer, reads the report’s context, and shows it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await renderOnServer(await open());
    expect(requireAuth).toHaveBeenCalled();
    expect(vi.mocked(serverFetch).mock.calls[0]?.[0]).toBe('/api/v1/feedback/fb_1/context');
    expect(
      screen.getByRole('heading', { level: 1, name: 'What the team sees' })
    ).toBeInTheDocument();
    expect(screen.getByText('Export to Word, please.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Your feedback' })).toHaveAttribute(
      'href',
      '/settings/feedback'
    );
  });

  it('encodes the id into the path it reads', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await open('a/b');
    expect(vi.mocked(serverFetch).mock.calls[0]?.[0]).toBe('/api/v1/feedback/a%2Fb/context');
  });

  it('says why nothing is shared, in the writer’s words', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ state: 'refused', reason: 'withdrawn' }));
    await renderOnServer(await open());
    expect(screen.getByRole('status')).toHaveTextContent(
      'You have withdrawn the team’s access to this.'
    );
    expect(screen.queryByText(/The writer has/)).toBeNull();
  });

  it('is the not-found page for a report that is not theirs', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(404, 'NOT_FOUND'));
    // `notFound` is a no-op in the test setup; the real one throws, so the page never reaches
    // its parse. What matters is that a 404 asks for the not-found page.
    await expect(open()).rejects.toBeInstanceOf(ServerLoadError);
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('refuses an answer that is not a context, rather than rendering it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ state: 'shown' }));
    await expect(open()).rejects.toThrow();
  });
});
