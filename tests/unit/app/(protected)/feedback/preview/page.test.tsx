// @vitest-environment happy-dom

/**
 * What the team would see of a note not sent yet (t-118): a thin shell over
 * `GET /api/v1/feedback/preview`, passing the query through.
 *
 * @see app/(protected)/feedback/preview/page.tsx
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

import FeedbackPreviewPage from '@/app/(protected)/feedback/preview/page';
import { serverFetch } from '@/lib/api/server-fetch';
import { notFound } from 'next/navigation';
import { ServerLoadError } from '@/lib/api/server-load';
import { apiFailure, apiSuccess } from '@/tests/helpers/api';
import { renderOnServer } from '@/tests/unit/components/app/feedback/helpers';

const SHOWN = {
  state: 'shown',
  context: {
    about: { kind: 'review', section: 'verdict', item: null },
    review: { state: 'unavailable' },
    rewrite: { state: 'none' },
    conversation: { state: 'none' },
  },
};

type Query = Record<string, string | string[] | undefined>;
const open = (query: Query = {}) => FeedbackPreviewPage({ searchParams: Promise.resolve(query) });
const fetched = () => vi.mocked(serverFetch).mock.calls[0]?.[0];

beforeEach(() => vi.clearAllMocks());

describe('FeedbackPreviewPage', () => {
  it('needs a signed-in writer, reads the preview for what the note is about, and shows it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await renderOnServer(await open({ kind: 'review', assessmentId: 'asm_1', section: 'verdict' }));
    expect(requireAuth).toHaveBeenCalled();
    expect(fetched()).toBe(
      '/api/v1/feedback/preview?kind=review&assessmentId=asm_1&section=verdict'
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'What the team would see' })
    ).toBeInTheDocument();
    expect(screen.getByText(/The review is no longer available/)).toBeInTheDocument();
  });

  it('passes a conversation’s id through on its own', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await open({ conversationId: 'conv_1' });
    expect(fetched()).toBe('/api/v1/feedback/preview?conversationId=conv_1');
  });

  it('passes every known key, and only those, taking the first of a repeated one and skipping empty ones', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess(SHOWN));
    await open({
      kind: 'rewrite',
      assessmentId: 'asm_1',
      rewriteId: 'rw_1',
      section: ['copy', 'verdict'],
      item: 'note-2',
      conversationId: '',
      workspaceId: 'ws_other',
      redirect: 'https://elsewhere.example',
      extra: undefined,
    });
    expect(fetched()).toBe(
      '/api/v1/feedback/preview?kind=rewrite&assessmentId=asm_1&rewriteId=rw_1&section=copy&item=note-2'
    );
  });

  it('says why nothing is shown, in the writer’s words', async () => {
    vi.mocked(serverFetch).mockResolvedValue(
      apiSuccess({ state: 'refused', reason: 'nothing_left' })
    );
    await renderOnServer(await open({ conversationId: 'conv_1' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'There is nothing to share: no review that is still there, and no conversation.'
    );
  });

  it('is the not-found page when the route does not know what it is asked about', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiFailure(404, 'NOT_FOUND'));
    // `notFound` is a no-op in the test setup; the real one throws, so the page never reaches
    // its parse. What matters is that a 404 asks for the not-found page.
    await expect(open({ kind: 'review', assessmentId: 'asm_x' })).rejects.toBeInstanceOf(
      ServerLoadError
    );
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('asks for the not-found page for a link this app did not make, before reading anything', async () => {
    // A conversation and a kind together: the route would refuse it (400).
    vi.mocked(notFound).mockImplementationOnce(() => {
      throw new Error('NEXT_NOT_FOUND');
    });

    await expect(open({ conversationId: 'conv_1', kind: 'bug' })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it('refuses an answer that is not a context, rather than rendering it', async () => {
    vi.mocked(serverFetch).mockResolvedValue(apiSuccess({ nope: true }));
    await expect(open({ conversationId: 'conv_1' })).rejects.toThrow();
  });
});
