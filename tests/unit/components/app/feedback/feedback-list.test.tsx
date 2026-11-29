// @vitest-environment happy-dom

/**
 * Tests: Your feedback (t-115), the list and the settings section linking to
 * it, with `PATCH /api/v1/feedback/{id}` (t-114) stubbed at `fetch`.
 *
 * @see components/app/feedback/feedback-list.tsx
 * @see components/app/feedback/your-feedback-section.tsx
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { FeedbackList } from '@/components/app/feedback/feedback-list';
import { MAX_LISTED_REPORTS } from '@/lib/app/feedback/wire';
import { YourFeedbackSection } from '@/components/app/feedback/your-feedback-section';
import {
  feedbackFetch,
  ok,
  refused,
  report,
  sent,
} from '@/tests/unit/components/app/feedback/helpers';

afterEach(() => vi.unstubAllGlobals());

const rows = () => screen.getAllByTestId('feedback-row');

describe('FeedbackList', () => {
  it('grants review access through the route, and shows what it answered', async () => {
    const fetchMock = feedbackFetch({
      patch: (id, body) =>
        ok(
          report({
            id,
            reviewAccess: (body as { reviewAccess: boolean }).reviewAccess,
            reviewAccessChangedAt: '2026-11-29T11:00:00.000Z',
          })
        ),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<FeedbackList initialReports={[report({ id: 'fb_1' })]} />);

    const toggle = screen.getByRole('switch', { name: 'The team may look at this review' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(sent(fetchMock, 'PATCH', '/api/v1/feedback/fb_1')).toEqual([{ reviewAccess: true }]);
  });

  it('keeps each switch waiting on its own change while another lands', async () => {
    let answerA: (r: Response) => void = () => undefined;
    const fetchMock = feedbackFetch({
      patch: (id) =>
        id === 'a'
          ? (new Promise<Response>((resolve) => (answerA = resolve)) as unknown as Response)
          : ok(report({ id, reviewAccess: true })),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<FeedbackList initialReports={[report({ id: 'a' }), report({ id: 'b' })]} />);
    const [a, b] = screen.getAllByRole('switch');
    fireEvent.click(a);
    fireEvent.click(b);
    await waitFor(() => expect(b).toHaveAttribute('aria-checked', 'true'));
    // B has landed; A is still in flight, so its switch stays disabled.
    expect(a).toBeDisabled();
    answerA(ok(report({ id: 'a', reviewAccess: true })));
    await waitFor(() => expect(a).toHaveAttribute('aria-checked', 'true'));
    expect(a).not.toBeDisabled();
  });

  it('withdraws it the same way', async () => {
    const fetchMock = feedbackFetch({ patch: (id) => ok(report({ id, reviewAccess: false })) });
    vi.stubGlobal('fetch', fetchMock);
    render(<FeedbackList initialReports={[report({ id: 'fb_2', reviewAccess: true })]} />);
    const toggle = screen.getByRole('switch', { name: 'The team may look at this review' });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(sent(fetchMock, 'PATCH', '/api/v1/feedback/fb_2')).toEqual([{ reviewAccess: false }]);
  });

  it('shows a refused grant in the route’s words, naming the report, and leaves it off', async () => {
    const fetchMock = feedbackFetch({
      patch: () =>
        refused(
          409,
          'NOT_IN_REVIEW_WORKSPACE',
          'Switch to the workspace this review is in to let the team look at it'
        ),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<FeedbackList initialReports={[report({ message: 'Too harsh on the opening.' })]} />);
    const toggle = screen.getByRole('switch', { name: 'The team may look at this review' });
    fireEvent.click(toggle);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too harsh on the opening.');
    expect(alert).toHaveTextContent('Switch to the workspace this review is in');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('offers no switch on a report with no review, and shows the confirmed summary first', () => {
    vi.stubGlobal('fetch', feedbackFetch({}));
    render(
      <FeedbackList
        initialReports={[
          report({ id: 'a', kind: 'bug', assessmentId: null, section: null, message: 'Broken.' }),
          report({ id: 'b', message: 'Long chat', summary: 'The verdict is too harsh.' }),
        ]}
      />
    );
    const [bug, review] = rows();
    expect(within(bug).queryByRole('switch')).toBeNull();
    expect(within(bug).getByText('Broken.')).toBeInTheDocument();
    expect(within(review).getByText('The verdict is too harsh.')).toBeInTheDocument();
    expect(within(review).getByRole('link', { name: 'The review it is about' })).toHaveAttribute(
      'href',
      '/assessments/asm_1'
    );
  });

  it('links to a review only in the workspace the writer is in, and says where the others are', () => {
    vi.stubGlobal('fetch', feedbackFetch({}));
    const workspaces = [
      { id: 'ws_a', name: 'Acme', status: 'ACTIVE' as const, active: true },
      { id: 'ws_b', name: 'Bravo', status: 'ACTIVE' as const, active: false },
      { id: 'ws_s', name: 'Sierra', status: 'SUSPENDED' as const, active: false },
    ];
    render(
      <FeedbackList
        workspaces={workspaces}
        initialReports={[
          report({ id: 'here', workspaceId: 'ws_a', assessmentId: 'asm_here' }),
          report({ id: 'there', workspaceId: 'ws_b', assessmentId: 'asm_there' }),
          report({ id: 'gone', workspaceId: 'ws_left', assessmentId: 'asm_gone' }),
          report({ id: 'held', workspaceId: 'ws_s', assessmentId: 'asm_held' }),
          report({ id: 'on', workspaceId: 'ws_b', assessmentId: 'asm_on', reviewAccess: true }),
        ]}
      />
    );
    const [here, there, gone, held, on] = rows();
    expect(within(here).getByRole('link', { name: 'The review it is about' })).toHaveAttribute(
      'href',
      '/assessments/asm_here'
    );
    expect(within(there).queryByRole('link', { name: 'The review it is about' })).toBeNull();
    expect(there).toHaveTextContent('The review is in Bravo. Switch to that workspace to open it.');
    expect(within(gone).queryByRole('link', { name: 'The review it is about' })).toBeNull();
    expect(gone).toHaveTextContent('The review is in a workspace you have left.');
    // A suspended workspace refuses a switch, so the row does not suggest one.
    expect(held).toHaveTextContent('The review is in Sierra, which is suspended.');
    expect(held).not.toHaveTextContent('Switch to that workspace');
    // A grant works only where the writer is; withdrawing works from anywhere.
    expect(within(here).getByRole('switch')).toBeEnabled();
    for (const row of [there, gone, held]) expect(within(row).getByRole('switch')).toBeDisabled();
    expect(within(on).getByRole('switch')).toBeEnabled();
  });

  it('names a refused report by the text its row shows, cut by character', async () => {
    const fetchMock = feedbackFetch({
      patch: () => refused(409, 'NO_REVIEW_TO_SHARE', 'Nothing to share'),
    });
    vi.stubGlobal('fetch', fetchMock);
    const summary = `${'a'.repeat(39)}😀 and more after the cut`;
    render(
      <FeedbackList initialReports={[report({ message: 'The long original words.', summary })]} />
    );
    fireEvent.click(screen.getByRole('switch'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`${'a'.repeat(39)}😀…`);
    expect(alert).not.toHaveTextContent('The long original words');
  });

  it('keeps one row’s refusal shown while another row’s change lands', async () => {
    const fetchMock = feedbackFetch({
      patch: (id) =>
        id === 'a'
          ? refused(409, 'NOT_IN_REVIEW_WORKSPACE', 'Switch to the workspace this review is in')
          : ok(report({ id, reviewAccess: true })),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <FeedbackList
        initialReports={[report({ id: 'a', message: 'Row A.' }), report({ id: 'b' })]}
      />
    );
    const [a, b] = screen.getAllByRole('switch');
    fireEvent.click(a);
    expect(await screen.findByRole('alert')).toHaveTextContent('Row A.');
    fireEvent.click(b);
    await waitFor(() => expect(b).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getByRole('alert')).toHaveTextContent('Row A.');
  });

  it('says when it shows only the most recent reports', () => {
    vi.stubGlobal('fetch', feedbackFetch({}));
    const many = Array.from({ length: MAX_LISTED_REPORTS }, (_, i) => report({ id: `r${i}` }));
    const { unmount } = render(<FeedbackList initialReports={many} />);
    expect(
      screen.getByText(`Showing the ${MAX_LISTED_REPORTS} you sent most recently.`)
    ).toBeInTheDocument();
    unmount();
    render(<FeedbackList initialReports={many.slice(1)} />);
    expect(screen.queryByText(/you sent most recently/)).toBeNull();
  });

  it('says where to send feedback when there is none', () => {
    render(<FeedbackList initialReports={[]} />);
    expect(screen.getByRole('link', { name: 'send feedback' })).toHaveAttribute(
      'href',
      '/feedback'
    );
  });
});

describe('YourFeedbackSection', () => {
  it('links to the list under settings', () => {
    render(<YourFeedbackSection userId="u1" />);
    expect(screen.getByRole('link', { name: 'See your feedback' })).toHaveAttribute(
      'href',
      '/settings/feedback'
    );
  });
});
