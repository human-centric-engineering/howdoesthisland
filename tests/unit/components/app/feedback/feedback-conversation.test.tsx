// @vitest-environment happy-dom

/**
 * Tests: talking a note through with the feedback listener (t-116), from the
 * feedback form, with the routes stubbed at `fetch` and the listener's turns
 * answered as the stream would answer them.
 *
 * @see components/app/feedback/feedback-conversation.tsx
 * @see components/app/feedback/conversation-client.ts
 * @see components/app/feedback/feedback-form.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { FeedbackForm } from '@/components/app/feedback/feedback-form';
import { FEEDBACK_TURN_CAP } from '@/lib/app/feedback/wire';
import { SHOW_WHAT_THEY_SEE, previewHref } from '@/components/app/feedback/schemas';
import { bodyOf, ok, refused, report, urlOf } from '@/tests/unit/components/app/feedback/helpers';

type Event = Record<string, unknown> & { type: string };

/** A turn's stream, as `sseResponse` frames it. */
const stream = (events: Event[]): Response =>
  new Response(
    events.map(({ type, ...data }) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join(''),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
  );

const reply = (text: string): Event[] => [
  { type: 'start', conversationId: 'conv_1' },
  { type: 'content', delta: text.slice(0, 5) },
  { type: 'content', delta: text.slice(5) },
  { type: 'done' },
];

const proposal = (summary: string): Event[] => [
  { type: 'start', conversationId: 'conv_1' },
  {
    type: 'capability_result',
    capabilitySlug: 'propose_feedback_summary',
    result: { success: true, data: { summary } },
  },
  { type: 'done' },
];

const TURNS = '/api/v1/feedback/conversation';
const CONFIRM = '/api/v1/feedback/conversation/conv_1/report';
const DIRECT = '/api/v1/feedback';

let turns: Array<() => Response | Promise<Response>>;
let answers: {
  confirm: (body: unknown) => Response;
  direct: (body: unknown) => Response | Promise<Response>;
};
let fetchMock: ReturnType<typeof vi.fn>;

const calls = (url: string) =>
  fetchMock.mock.calls
    .filter(
      ([u, init]) => urlOf(u as RequestInfo) === url && (init as RequestInit)?.method === 'POST'
    )
    .map(([, init]) => bodyOf(init as RequestInit));

beforeEach(() => {
  turns = [];
  answers = {
    confirm: (b) => ok(report({ summary: (b as { summary: string }).summary }), 201),
    direct: () => ok(report(), 201),
  };
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url === TURNS) {
      const next = turns.shift();
      if (!next) throw new Error('no turn answer left');
      return next();
    }
    if (url === CONFIRM) return answers.confirm(bodyOf(init));
    if (url === DIRECT) return answers.direct(bodyOf(init));
    throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const about = { assessmentId: 'asm_1', section: 'verdict' as const };
const NOTE = 'The verdict misses that my reader is a regulator.';

function renderForm(props: Partial<Parameters<typeof FeedbackForm>[0]> = {}) {
  const onSent = vi.fn();
  const onSendingChange = vi.fn();
  render(
    <FeedbackForm
      about={about}
      kind="review"
      onSent={onSent}
      onSendingChange={onSendingChange}
      onCancel={() => undefined}
      {...props}
    />
  );
  return { onSent, onSendingChange };
}

/** Write the note and choose to talk it through. */
async function talk(note = NOTE) {
  fireEvent.change(screen.getByLabelText('Your note'), { target: { value: note } });
  fireEvent.click(screen.getByRole('button', { name: 'Talk it through first' }));
  await screen.findByRole('list', { name: 'Your conversation' });
}

const conversation = () => screen.getByRole('list', { name: 'Your conversation' });

describe('starting a conversation', () => {
  it('needs a note first, as sending does', async () => {
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Talk it through first' }));

    expect(await screen.findByText('Say what you think')).toBeInTheDocument();
    expect(calls(TURNS)).toEqual([]);
  });

  it('starts from the note and what it is about, leaving review access to the confirmation', async () => {
    turns.push(() => stream(reply('What did you expect it to say?')));
    renderForm();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /The team may see this review and my copy/ })
    );

    await talk();

    expect(calls(TURNS)).toEqual([
      { draft: { kind: 'review', message: NOTE, assessmentId: 'asm_1', section: 'verdict' } },
    ]);
    await within(conversation()).findByText('What did you expect it to say?');
    const said = within(conversation()).getAllByRole('listitem');
    expect(said.map((li) => li.textContent)).toEqual([
      `You: ${NOTE}`,
      'The listener: What did you expect it to say?',
    ]);
    expect(await screen.findByLabelText('Your reply')).toBeInTheDocument();
  });

  it('draws no empty bubble while the listener has said nothing yet', async () => {
    let answer: (r: Response) => void = () => undefined;
    turns.push(() => new Promise<Response>((resolve) => (answer = resolve)));
    renderForm();

    await talk();

    expect(await screen.findByText('Listening…')).toBeInTheDocument();
    expect(within(conversation()).getAllByRole('listitem')).toHaveLength(1);
    answer(stream(reply('Which part?')));
    await within(conversation()).findByText('Which part?');
  });

  it('clears a failed send when the writer chooses to talk it through instead', async () => {
    answers.direct = () => refused(500, 'INTERNAL_ERROR', 'Something went wrong.');
    turns.push(() => stream(reply('Which part?')));
    renderForm();
    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: NOTE } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Something went wrong/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Talk it through first' }));
    // Back is disabled while the listener's reply streams: wait until it can
    // be pressed, or a slow runner clicks a disabled button and nothing happens.
    const back = await screen.findByRole('button', { name: 'Back to my note' });
    await waitFor(() => expect(back).toBeEnabled());
    fireEvent.click(back);

    await screen.findByLabelText('Your note');
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
  });

  it('takes the next turn in the same conversation', async () => {
    turns.push(() => stream(reply('Who is the reader?')));
    turns.push(() => stream(reply('How much does it matter?')));
    renderForm();
    await talk();

    fireEvent.change(await screen.findByLabelText('Your reply'), {
      target: { value: 'A regulator.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    await within(conversation()).findByText('How much does it matter?');
    expect(calls(TURNS)[1]).toEqual({ conversationId: 'conv_1', message: 'A regulator.' });
  });

  it('drops a reply the listener withdrew, keeping what it said after', async () => {
    turns.push(() =>
      stream([
        { type: 'start', conversationId: 'conv_1' },
        { type: 'content', delta: 'Half a tho' },
        { type: 'content_reset' },
        { type: 'content', delta: 'Which part?' },
        { type: 'done' },
      ])
    );
    renderForm();

    await talk();

    await within(conversation()).findByText('Which part?');
    expect(within(conversation()).queryByText(/Half a tho/)).not.toBeInTheDocument();
  });
});

describe('going back', () => {
  it('returns to the form with the note and its kind as they were', async () => {
    turns.push(() => stream(reply('What did you expect?')));
    renderForm();
    await talk();
    await screen.findByLabelText('Your reply');

    fireEvent.click(screen.getByRole('button', { name: 'Back to my note' }));

    expect(await screen.findByLabelText('Your note')).toHaveValue(NOTE);
    expect(screen.getByRole('radio', { name: 'This review doesn’t land with me' })).toBeChecked();
    expect(screen.queryByRole('list', { name: 'Your conversation' })).not.toBeInTheDocument();
  });

  it('locks the reply while the note is being sent', async () => {
    turns.push(() => stream(reply('What did you expect?')));
    let release: (r: Response) => void = () => undefined;
    // The send waits until the test releases it.
    answers.direct = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    renderForm();
    await talk();
    const box = await screen.findByLabelText('Your reply');

    fireEvent.click(screen.getByRole('button', { name: 'Send my note as written' }));

    await waitFor(() => expect(box).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Reply' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back to my note' })).toBeDisabled();
    release(ok(report(), 201));
    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
  });
});

describe('a reply refused for now', () => {
  it('after a rate limit, puts the reply back to send again, and keeps the conversation', async () => {
    turns.push(() => stream(reply('Who is the reader?')));
    turns.push(() => refused(429, 'RATE_LIMIT_EXCEEDED', 'Too many requests.'));
    turns.push(() => stream(reply('How much does it matter?')));
    renderForm();
    await talk();

    fireEvent.change(await screen.findByLabelText('Your reply'), {
      target: { value: 'A regulator.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText(/That reply didn’t go/)).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toHaveValue('A regulator.');
    expect(within(conversation()).queryByText('A regulator.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    await within(conversation()).findByText('How much does it matter?');
    expect(screen.queryByText(/That reply didn’t go/)).not.toBeInTheDocument();
    expect(calls(TURNS)[2]).toEqual({ conversationId: 'conv_1', message: 'A regulator.' });
  });

  it('does not send a reply again after no answer, which the server may already hold', async () => {
    turns.push(() => stream(reply('Who is the reader?')));
    turns.push(() => {
      throw new TypeError('Failed to fetch');
    });
    renderForm();
    await talk();

    fireEvent.change(await screen.findByLabelText('Your reply'), {
      target: { value: 'A regulator.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText(/You can still send your note/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
  });
});

describe('a summary already proposed', () => {
  it('can still be sent when a later turn stops the conversation', async () => {
    turns.push(() => stream(proposal('My reader is a regulator.')));
    turns.push(() =>
      stream([
        { type: 'start', conversationId: 'conv_1' },
        { type: 'error', code: 'budget_exceeded', message: 'Over budget.' },
      ])
    );
    renderForm();
    await talk();

    fireEvent.click(await screen.findByRole('button', { name: 'Keep talking' }));
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: 'And one more.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText(/can’t go on just now/)).toBeInTheDocument();
    expect(screen.getByLabelText('The summary the team will read')).toHaveValue(
      'My reader is a regulator.'
    );
    expect(screen.queryByRole('button', { name: 'Keep talking' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send with this summary' }));

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(CONFIRM)).toEqual([
      { summary: 'My reader is a regulator.', contextAccess: false },
    ]);
  });
});

describe('confirming the summary', () => {
  it('shows the proposed summary to edit, and sends it with the conversation, as edited', async () => {
    turns.push(() => stream(proposal('The verdict should allow for a regulator.')));
    const { onSent } = renderForm();
    await talk();

    const summary = await screen.findByLabelText('The summary the team will read');
    expect(summary).toHaveValue('The verdict should allow for a regulator.');
    fireEvent.change(summary, { target: { value: 'My reader is a regulator, not a buyer.' } });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: /The team may see this review, my copy and our conversation/,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send with this summary' }));

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(CONFIRM)).toEqual([
      { summary: 'My reader is a regulator, not a buyer.', contextAccess: true },
    ]);
    expect(calls(DIRECT)).toEqual([]);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('always offers the agreement here, off unless turned on, and says it covers the conversation and the review', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm();
    await talk();

    const box = await screen.findByRole('checkbox', {
      name: 'The team may see this review, my copy and our conversation',
    });
    expect(box).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Send with this summary' }));
    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(CONFIRM)).toEqual([{ summary: 'A summary.', contextAccess: false }]);
  });

  it('offers it for a conversation about no review too, labelled for the conversation alone, and sends it', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm({ about: null, kind: 'request' });
    await talk('Let me export to Word.');

    // The form had no checkbox (nothing to share there); a conversation is always shareable.
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'The team may see our conversation' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send with this summary' }));

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(CONFIRM)).toEqual([{ summary: 'A summary.', contextAccess: true }]);
    // The first turn names no agreement: it waits for this step.
    expect(calls(TURNS)).toEqual([
      { draft: { kind: 'request', message: 'Let me export to Word.' } },
    ]);
  });

  it('asks afresh: the confirmation starts off even when the form’s box was on, and confirming as is sends false', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /The team may see this review and my copy/ })
    );
    await talk();

    expect(await screen.findByRole('checkbox', { name: /our conversation/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Send with this summary' }));
    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(CONFIRM)).toEqual([{ summary: 'A summary.', contextAccess: false }]);
  });

  it('shows the preview of this conversation, opened without a referrer', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm();
    await talk();

    const link = await screen.findByRole('link', { name: SHOW_WHAT_THEY_SEE });
    expect(link).toHaveAttribute('href', previewHref({ conversationId: 'conv_1' }));
    expect(link.getAttribute('href')).toBe('/feedback/preview?conversationId=conv_1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('sends the note as written with the form’s agreement even though the confirmation is off', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /The team may see this review and my copy/ })
    );
    await talk();
    await screen.findByRole('checkbox', { name: /our conversation/ });
    fireEvent.click(screen.getByRole('button', { name: 'Send my note as written' }));
    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(DIRECT)).toEqual([expect.objectContaining({ contextAccess: true })]);
  });

  it('sends the note as written with the confirmation’s agreement when only that was turned on', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm();
    await talk();
    fireEvent.click(await screen.findByRole('checkbox', { name: /our conversation/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send my note as written' }));
    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(DIRECT)).toEqual([expect.objectContaining({ contextAccess: true })]);
  });

  it('sends a note about no review as written without the agreement, so it is never refused for it', async () => {
    turns.push(() => stream(proposal('A summary.')));
    renderForm({ about: null, kind: 'request' });
    await talk('Let me export to Word.');
    // Turned on for the conversation, which a note sent as written does not carry.
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'The team may see our conversation' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send my note as written' }));

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(DIRECT)).toEqual([{ kind: 'request', message: 'Let me export to Word.' }]);
  });

  it('sends nothing until the writer confirms: they can keep talking instead', async () => {
    turns.push(() => stream(proposal('A first summary.')));
    turns.push(() => stream(proposal('A better summary.')));
    renderForm();
    await talk();

    fireEvent.click(await screen.findByRole('button', { name: 'Keep talking' }));
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: 'Not quite.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(await screen.findByLabelText('The summary the team will read')).toHaveValue(
      'A better summary.'
    );
    expect(calls(CONFIRM)).toEqual([]);
    expect(calls(DIRECT)).toEqual([]);
  });

  it('keeps the summary and says why when the send fails, and tells the dialog while it sends', async () => {
    turns.push(() => stream(proposal('The summary.')));
    answers.confirm = () => refused(409, 'FEEDBACK_ALREADY_SENT', 'Already sent.');
    const { onSent, onSendingChange } = renderForm();
    await talk();

    fireEvent.click(await screen.findByRole('button', { name: 'Send with this summary' }));

    expect(await screen.findByText(/Already sent/)).toBeInTheDocument();
    expect(screen.getByLabelText('The summary the team will read')).toHaveValue('The summary.');
    expect(onSent).not.toHaveBeenCalled();
    expect(onSendingChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('falling back to the note as written', () => {
  const fallback = () => screen.getByRole('button', { name: 'Send my note as written' });

  it('offers it when the listener’s budget refuses the turn, and sends the note alone', async () => {
    turns.push(() =>
      stream([
        { type: 'start', conversationId: 'conv_1' },
        { type: 'error', code: 'budget_exceeded', message: 'Over budget.' },
      ])
    );
    const { onSent } = renderForm();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /The team may see this review and my copy/ })
    );
    await talk();

    expect(await screen.findByText(/can’t go on just now/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    fireEvent.click(fallback());

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    expect(calls(DIRECT)).toEqual([
      {
        kind: 'review',
        message: NOTE,
        assessmentId: 'asm_1',
        section: 'verdict',
        contextAccess: true,
      },
    ]);
    expect(calls(CONFIRM)).toEqual([]);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('offers it at the turn cap, in the route’s words', async () => {
    turns.push(() => stream(reply('Go on?')));
    turns.push(() =>
      refused(409, 'FEEDBACK_TURN_CAP', 'This conversation has reached its 8 turns.')
    );
    renderForm();
    await talk();

    fireEvent.change(await screen.findByLabelText('Your reply'), { target: { value: 'More.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(
      await screen.findByText(/This conversation has reached its 8 turns\. You can still send/)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
  });

  it(`stops offering a reply once the writer has taken ${FEEDBACK_TURN_CAP} turns`, async () => {
    for (let i = 0; i < FEEDBACK_TURN_CAP; i++) turns.push(() => stream(reply(`Question ${i}?`)));
    renderForm();
    await talk();

    for (let i = 1; i < FEEDBACK_TURN_CAP; i++) {
      fireEvent.change(await screen.findByLabelText('Your reply'), {
        target: { value: `Answer ${i}.` },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
      await within(conversation()).findByText(`Question ${i}?`);
    }

    expect(await screen.findByText(/That is as far as this conversation goes/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    expect(calls(TURNS)).toHaveLength(FEEDBACK_TURN_CAP);
  });

  it('offers it when the listener is not there at all', async () => {
    turns.push(() =>
      refused(503, 'FEEDBACK_LISTENER_UNAVAILABLE', 'The feedback conversation is not available')
    );
    renderForm();

    await talk();

    expect(
      await screen.findByText(/The feedback conversation is not available/)
    ).toBeInTheDocument();
    expect(fallback()).toBeEnabled();
  });

  it('offers it when the stream ends with nothing said', async () => {
    turns.push(() => stream([{ type: 'start', conversationId: 'conv_1' }]));
    renderForm();

    await talk();

    expect(await screen.findByText(/can’t go on just now/)).toBeInTheDocument();
    expect(within(conversation()).getAllByRole('listitem')).toHaveLength(1);
  });

  it('can be taken at any point, mid-conversation too', async () => {
    turns.push(() => stream(reply('What did you expect?')));
    renderForm({ about: null, kind: 'request' });
    await talk('Let me export to Word.');

    await screen.findByLabelText('Your reply');
    fireEvent.click(fallback());

    await waitFor(() =>
      expect(calls(DIRECT)).toEqual([{ kind: 'request', message: 'Let me export to Word.' }])
    );
  });
});
