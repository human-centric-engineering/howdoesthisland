// @vitest-environment happy-dom

/**
 * Tests: the feedback form (t-115) and the Feedback page it backs, with the
 * feedback route stubbed at `fetch`.
 *
 * @see components/app/feedback/feedback-form.tsx
 * @see components/app/feedback/schemas.ts
 * @see app/(protected)/feedback/page.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getServerSession = vi.fn();
vi.mock('@/lib/auth/utils', () => ({ getServerSession: () => getServerSession() }));
const clearInvalidSession = vi.fn();
vi.mock('@/lib/auth/clear-session', () => ({
  clearInvalidSession: (to: string) => clearInvalidSession(to),
}));

import { FeedbackForm } from '@/components/app/feedback/feedback-form';
import { SHOW_WHAT_THEY_SEE, kindsFor, previewHref } from '@/components/app/feedback/schemas';
import FeedbackPage from '@/app/(protected)/feedback/page';
import {
  feedbackFetch,
  ok,
  refused,
  report,
  sent,
} from '@/tests/unit/components/app/feedback/helpers';

let fetchMock: ReturnType<typeof feedbackFetch>;

beforeEach(() => {
  fetchMock = feedbackFetch({});
  vi.stubGlobal('fetch', fetchMock);
  getServerSession.mockResolvedValue({ user: { id: 'u1' } });
});
afterEach(() => vi.unstubAllGlobals());

const posts = () => sent(fetchMock, 'POST', '/api/v1/feedback');

function write(note: string) {
  fireEvent.change(screen.getByLabelText('Your note'), { target: { value: note } });
}

describe('FeedbackForm — about a review', () => {
  const about = { assessmentId: 'asm_1', section: 'copy' as const, item: 'note-2' };

  it('has the review-access checkbox off by default, with its help, and sends it off', async () => {
    render(<FeedbackForm about={about} kind="review" />);
    const access = screen.getByRole('checkbox', {
      name: /The team may see this review and my copy/,
    });
    expect(access).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'About the team’s access' })).toBeInTheDocument();

    write('Note 2 is wrong.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toMatchObject({ contextAccess: false });
  });

  it('points “Show what they’d see” at the preview of this note, in a new tab', () => {
    render(<FeedbackForm about={about} kind="review" />);
    const link = screen.getByRole('link', { name: SHOW_WHAT_THEY_SEE });
    expect(link).toHaveAttribute('href', previewHref({ kind: 'review', about }));
    expect(link.getAttribute('href')).toBe(
      '/feedback/preview?kind=review&assessmentId=asm_1&section=copy&item=note-2'
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('follows the kind and says the rewrite is shared only for a rewrite report', () => {
    const onRewrite = { assessmentId: 'asm_1', rewriteId: 'rw_1' };
    render(<FeedbackForm about={onRewrite} kind="rewrite" />);
    const link = () => screen.getByRole('link', { name: SHOW_WHAT_THEY_SEE });
    expect(link().getAttribute('href')).toBe(
      '/feedback/preview?kind=rewrite&assessmentId=asm_1&rewriteId=rw_1'
    );
    fireEvent.click(screen.getByRole('button', { name: 'About the team’s access' }));
    expect(screen.getByText(/and the rewrite, to understand/)).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    fireEvent.click(screen.getByRole('radio', { name: 'Something that worked well' }));
    // Not a rewrite report any more: the preview no longer names the rewrite.
    expect(link().getAttribute('href')).toBe('/feedback/preview?kind=praise&assessmentId=asm_1');
  });

  it('sends review access when it is turned on', async () => {
    render(<FeedbackForm about={about} kind="review" />);
    fireEvent.click(
      screen.getByRole('checkbox', { name: /The team may see this review and my copy/ })
    );
    write('Note 2 is wrong.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({
      kind: 'review',
      message: 'Note 2 is wrong.',
      assessmentId: 'asm_1',
      section: 'copy',
      item: 'note-2',
      contextAccess: true,
    });
  });

  it('shows a failed send with <SaveError>, in the route’s words, and keeps the note', async () => {
    fetchMock = feedbackFetch({
      post: () => refused(429, 'RATE_LIMIT_EXCEEDED', 'Too many reports. Try again later.'),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<FeedbackForm about={about} kind="review" />);
    write('Note 2 is wrong.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many reports');
    expect(screen.getByLabelText('Your note')).toHaveValue('Note 2 is wrong.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('sends nothing for an empty note, and says why', async () => {
    render(<FeedbackForm about={about} kind="review" />);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Say what you think')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('names the rewrite only in a rewrite report', async () => {
    const onRewrite = { assessmentId: 'asm_1', rewriteId: 'rw_1' };
    const { unmount } = render(<FeedbackForm about={onRewrite} kind="rewrite" />);
    expect(screen.getByRole('radio', { name: 'This rewrite got it wrong' })).toBeChecked();
    // What each kind attaches is said beside the choice, and who reads the note beside it.
    expect(screen.getByRole('button', { name: 'About what it is about' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About your note' })).toBeInTheDocument();
    write('It lost the offer.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({
      kind: 'rewrite',
      message: 'It lost the offer.',
      assessmentId: 'asm_1',
      rewriteId: 'rw_1',
      contextAccess: false,
    });
    unmount();

    render(<FeedbackForm about={onRewrite} kind="rewrite" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Something that worked well' }));
    write('Lovely.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]).toEqual({
      kind: 'praise',
      message: 'Lovely.',
      assessmentId: 'asm_1',
      contextAccess: false,
    });
  });
});

describe('kindsFor', () => {
  it('offers review and rewrite only where there is one to name', () => {
    expect(kindsFor(null)).toEqual(['request', 'bug', 'praise', 'other']);
    expect(kindsFor({ assessmentId: 'a' })[0]).toBe('review');
    expect(kindsFor({ assessmentId: 'a' })).not.toContain('rewrite');
    expect(kindsFor({ assessmentId: 'a', rewriteId: 'r' }).slice(0, 2)).toEqual([
      'rewrite',
      'review',
    ]);
  });
});

describe('the Feedback page (the nav entry)', () => {
  it('opens the form with no review attached', async () => {
    render(await FeedbackPage());
    expect(screen.getByText(/The HowDoesThisLand team reads every note/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('link', { name: SHOW_WHAT_THEY_SEE })).toBeNull();
    expect(screen.queryByRole('radio', { name: /review doesn’t land/ })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Something I’d like it to do' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Something broke' }));
    write('The PDF button does nothing.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({ kind: 'bug', message: 'The PDF button does nothing.' });
    expect(await screen.findByRole('status')).toHaveTextContent('Your feedback');

    // No dialog to close here: the form comes back, empty, for another note.
    fireEvent.click(screen.getByRole('button', { name: 'Send more feedback' }));
    expect(screen.getByLabelText('Your note')).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Something I’d like it to do' })).toBeChecked();
  });

  it('clears an expired session, coming back here after signing in', async () => {
    getServerSession.mockResolvedValue(null);
    clearInvalidSession.mockImplementation(() => {
      throw new Error('redirected');
    });
    await expect(FeedbackPage()).rejects.toThrow('redirected');
    expect(clearInvalidSession).toHaveBeenCalledWith('/feedback');
  });

  it('answers a stored report without treating it as a failure', async () => {
    fetchMock = feedbackFetch({ post: () => ok(report({ kind: 'request' }), 201) });
    vi.stubGlobal('fetch', fetchMock);
    render(await FeedbackPage());
    write('Dark mode, please.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
