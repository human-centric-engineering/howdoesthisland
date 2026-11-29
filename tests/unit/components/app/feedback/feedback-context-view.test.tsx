// @vitest-environment happy-dom

/**
 * Tests: the view of what a feedback report is about (t-118), shared by the
 * team's page and the writer's two previews.
 *
 * `loadReport` and `<Report>` are stubbed at their modules: the review's own
 * rendering is tested with the report. What is tested here is what the view
 * does with an answer: which words a refusal gets for whom, which parts it
 * shows and in what order, what it hands the report loader, and the CSS rule
 * that outlines the part reacted to.
 *
 * @see components/app/feedback/feedback-context-view.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

const loadReport = vi.hoisted(() => vi.fn());
const apiModel = vi.hoisted(() => vi.fn());
vi.mock('@/lib/app/reports/load', () => ({
  loadReport,
  apiReportSource: { model: apiModel },
}));
vi.mock('@/components/app/report/report', () => ({
  Report: ({ variant, view }: { variant: string; view: { marker: string } }) => (
    <div data-testid="report" data-variant={variant}>
      {view.marker}
    </div>
  ),
}));
vi.mock('@/components/app/report/report-states', () => ({
  ReportUnreadable: () => <p>Unreadable report</p>,
}));

import { renderOnServer } from '@/tests/unit/components/app/feedback/helpers';
import { FeedbackContextView } from '@/components/app/feedback/feedback-context-view';
import {
  CONTEXT_REFUSALS,
  type AdminFeedbackContext,
  type ContextRefusal,
  type FeedbackContextWire,
} from '@/lib/app/feedback/wire';

const REFUSAL_WORDS: Record<'team' | 'writer', Record<ContextRefusal, string>> = {
  team: {
    not_granted: 'The writer has not let the team see what this report is about.',
    withdrawn: 'The writer has withdrawn the team’s access to what this report is about.',
    writer_left:
      'The writer has left the workspace this report came from, so the team can no longer see what it is about.',
    writer_erased: 'The writer’s account was erased, so what this report was about is not shown.',
    nothing_left:
      'Nothing this report was about is left to show: its review, if it had one, is gone, and there is no conversation.',
  },
  writer: {
    not_granted: 'You have not let the team see this yet.',
    withdrawn: 'You have withdrawn the team’s access to this.',
    writer_left:
      'You have left the workspace this came from, so the team cannot see what it is about.',
    writer_erased: 'This account is being deleted.',
    nothing_left: 'There is nothing to share: no review that is still there, and no conversation.',
  },
};

const context = (over: Partial<FeedbackContextWire> = {}): AdminFeedbackContext => ({
  state: 'shown',
  context: {
    about: { kind: 'review', section: null, item: null },
    review: { state: 'none' },
    rewrite: { state: 'none' },
    conversation: { state: 'none' },
    ...over,
  },
});

const REVIEW = {
  state: 'shown' as const,
  assessment: { id: 'asm_1', text: 'my copy' },
};

/** The rendered view, with its async review part awaited. */
const show = (answer: AdminFeedbackContext, viewer: 'team' | 'writer' = 'team') =>
  renderOnServer(<FeedbackContextView answer={answer} viewer={viewer} />);

/** The highlight rule the review part emitted, or null. */
const rule = (container: HTMLElement) => container.querySelector('style')?.textContent ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  loadReport.mockResolvedValue({ kind: 'ready', view: { marker: 'the report' } });
});

describe('a refusal', () => {
  const cases = CONTEXT_REFUSALS.flatMap((reason) =>
    (['team', 'writer'] as const).map((viewer) => [reason, viewer] as const)
  );

  it.each(cases)('says %s in the %s’s words, and shows nothing else', async (reason, viewer) => {
    await show({ state: 'refused', reason }, viewer);
    expect(screen.getByRole('status')).toHaveTextContent(REFUSAL_WORDS[viewer][reason]);
    expect(screen.queryByTestId('report')).toBeNull();
    expect(loadReport).not.toHaveBeenCalled();
  });

  it('words every refusal differently for the team and the writer', () => {
    for (const reason of CONTEXT_REFUSALS) {
      expect(REFUSAL_WORDS.team[reason]).not.toBe(REFUSAL_WORDS.writer[reason]);
    }
  });
});

describe('what is shown', () => {
  it('says what it is about: the kind, then the part, as the report names it', async () => {
    await show(
      context({
        about: { kind: 'review', section: 'recommendations', item: 'rec-3' },
        review: REVIEW,
      })
    );
    expect(screen.getByText('This review doesn’t land with me')).toBeInTheDocument();
    expect(screen.getByText('recommendations · rec-3')).toBeInTheDocument();
    expect(screen.getByText('recommendations · rec-3').closest('p')?.textContent).toMatch(
      /about recommendations · rec-3, outlined in the review below\.$/
    );
  });

  it.each([
    ['unavailable', { state: 'unavailable' as const }],
    ['none', { state: 'none' as const }],
    ['not_ready', { state: 'not_ready' as const }],
  ])('does not say “outlined” when the review is %s', async (_s, review) => {
    await show(
      context({ about: { kind: 'review', section: 'recommendations', item: 'rec-3' }, review })
    );
    const line = screen.getByText('recommendations · rec-3').closest('p');
    expect(line?.textContent).not.toMatch(/outlined/);
    expect(line?.textContent).toMatch(/about recommendations · rec-3\.$/);
  });

  it('names no part when the report is about the whole', async () => {
    await show(context({ about: { kind: 'bug', section: null, item: null } }));
    expect(screen.getByText('Something broke')).toBeInTheDocument();
    expect(screen.queryByText(/outlined in the review below/)).toBeNull();
  });

  it('shows the conversation turn by turn, the writer’s apart from the assistant’s', async () => {
    await show(
      context({
        conversation: {
          state: 'shown',
          turns: [
            { from: 'writer', text: 'It misses my reader.', at: '2026-11-29T10:00:00.000Z' },
            { from: 'listener', text: 'Who is your reader?', at: '2026-11-29T10:01:00.000Z' },
          ],
        },
      })
    );
    const section = screen.getByRole('region', { name: 'The conversation' });
    const [writer, assistant] = within(section).getAllByRole('listitem');
    expect(writer).toHaveTextContent('The writer');
    expect(writer).toHaveTextContent('It misses my reader.');
    expect(writer).toHaveTextContent('29 Nov 2026, 10:00 UTC');
    expect(assistant).toHaveTextContent('The feedback assistant');
    expect(assistant).toHaveTextContent('Who is your reader?');
    expect(assistant).not.toHaveTextContent('The writer');
    // Said apart: the writer's turn is indented and filled, the assistant's boxed.
    expect(writer.className).not.toBe(assistant.className);
  });

  it('says a conversation or rewrite that is gone is no longer available', async () => {
    await show(
      context({ conversation: { state: 'unavailable' }, rewrite: { state: 'unavailable' } })
    );
    expect(screen.getByText('The conversation is no longer available.')).toBeInTheDocument();
    expect(screen.getByText('The rewrite is no longer available.')).toBeInTheDocument();
  });

  it('shows the rewrite’s focus and draft, and says when it produced no text', async () => {
    await show(
      context({ rewrite: { state: 'shown', focus: 'Tighter opening', draft: 'New copy.' } })
    );
    expect(screen.getByText('Focus: Tighter opening')).toBeInTheDocument();
    expect(screen.getByText('New copy.')).toBeInTheDocument();
    await show(context({ rewrite: { state: 'shown', focus: 'Tighter opening', draft: '' } }));
    expect(screen.getByText('The rewrite produced no text.')).toBeInTheDocument();
  });

  it('shows nothing for a part there is none of', async () => {
    await show(context());
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByTestId('report')).toBeNull();
    expect(loadReport).not.toHaveBeenCalled();
  });

  it('puts the short parts before the review', async () => {
    await show(
      context({
        conversation: {
          state: 'shown',
          turns: [{ from: 'writer', text: 'Hello.', at: '2026-11-29T10:00:00.000Z' }],
        },
        rewrite: { state: 'shown', focus: 'f', draft: 'd' },
        review: REVIEW,
      })
    );
    const report = screen.getByTestId('report');
    const conversation = screen.getByRole('region', { name: 'The conversation' });
    const rewrite = screen.getByRole('region', { name: 'The rewrite' });
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(conversation, rewrite)).toBe(true);
    expect(follows(rewrite, report)).toBe(true);
  });
});

describe('the review', () => {
  it('is drawn by <Report> in its shared variant, read from what the answer holds', async () => {
    await show(context({ review: REVIEW }));
    const report = screen.getByTestId('report');
    expect(report).toHaveAttribute('data-variant', 'shared');
    expect(report).toHaveTextContent('the report');

    // The loader reads the answer's two parts, never the API: no second read.
    expect(loadReport).toHaveBeenCalledTimes(1);
    const [, source, logAs] = loadReport.mock.calls[0];
    await expect(source.assessment()).resolves.toEqual(REVIEW.assessment);
    // The model never travels in the answer: it is read in process, by slug and version.
    apiModel.mockResolvedValue({ slug: 'persuasion' });
    await expect(source.model('persuasion', '0.6.0')).resolves.toEqual({ slug: 'persuasion' });
    expect(apiModel).toHaveBeenCalledWith('persuasion', '0.6.0');
    expect(logAs).toEqual({ view: 'feedback-context' });
  });

  it('passes a model not found through as the loader expects it (null)', async () => {
    await show(context({ review: REVIEW }));
    apiModel.mockResolvedValue(null);
    await expect(loadReport.mock.calls[0][1].model('x', '1')).resolves.toBeNull();
  });

  it('says so when the report cannot be read', async () => {
    loadReport.mockResolvedValue({ kind: 'unreadable' });
    await show(context({ review: REVIEW }));
    expect(await screen.findByText('Unreadable report')).toBeInTheDocument();
    expect(screen.queryByTestId('report')).toBeNull();
  });

  it('says it is no longer available when it was deleted or purged', async () => {
    await show(context({ review: { state: 'unavailable' } }));
    expect(screen.getByText(/The review is no longer available/)).toHaveTextContent(
      'or the writer has left the workspace'
    );
    expect(loadReport).not.toHaveBeenCalled();
  });
});

describe('a review with no report yet', () => {
  it('says it is still running or did not finish, and loads nothing', async () => {
    await show(context({ review: { state: 'not_ready' } }));
    expect(
      screen.getByText('The review has no report yet: it is still running, or it did not finish.')
    ).toBeInTheDocument();
    expect(loadReport).not.toHaveBeenCalled();
    expect(screen.queryByTestId('report')).toBeNull();
  });
});

describe('the outline on the part reacted to', () => {
  const about = (section: FeedbackContextWire['about']['section'], item: string | null) => ({
    kind: 'review' as const,
    section,
    item,
  });

  it('names the section and a valid item', async () => {
    const container = await show(
      context({ about: about('recommendations', 'rec-3'), review: REVIEW })
    );
    screen.getByTestId('report');
    const css = rule(container);
    expect(css).toContain('[data-feedback-context] #recommendations{');
    // The item's own id, exactly: `rec-3`, never another id that ends with it.
    expect(css).toContain('[data-feedback-context] [id="rec-3"]{');
  });

  it('accepts an item with underscores, as a dimension’s key carries', async () => {
    const container = await show(
      context({ about: about('verdict', 'dim-aud_hook'), review: REVIEW })
    );
    screen.getByTestId('report');
    expect(rule(container)).toContain('[id="dim-aud_hook"]');
  });

  it('names the section alone when there is no item, and nothing when there is neither', async () => {
    const container = await show(context({ about: about('verdict', null), review: REVIEW }));
    screen.getByTestId('report');
    expect(rule(container)).toBe(
      '[data-feedback-context] #verdict{outline:2px solid var(--color-primary);outline-offset:4px}'
    );
    const none = await show(context({ about: about(null, null), review: REVIEW }));
    screen.getByTestId('report');
    expect(rule(none)).toBeNull();
  });

  it.each([
    ['a quote and bracket', 'x"] , body{display:none} [id$="y'],
    ['a space', 'rec 3'],
    ['a capital', 'Rec-3'],
    ['a selector character', 'rec-3,body'],
    ['too long', 'a'.repeat(65)],
  ])('emits no item rule for an item outside the grammar (%s)', async (_why, item) => {
    const container = await show(context({ about: about('verdict', item), review: REVIEW }));
    screen.getByTestId('report');
    const css = rule(container);
    // The section's own rule stands; the item's does not, and nothing of the item leaks.
    expect(css).toContain('#verdict{');
    expect(css).not.toContain('[id=');
    expect(css).not.toContain('display:none');
  });
});
