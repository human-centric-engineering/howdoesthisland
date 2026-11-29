// @vitest-environment happy-dom

/**
 * Tests: reading one turn of a feedback conversation (t-116), at `fetch`.
 * The dialog's tests drive the common turns; these hold the stream reader to
 * the edges: a refusal or a network failure before the stream, a stream with
 * no body, a tool result that is not a summary, a last frame with no blank
 * line, and a stream that breaks or is closed.
 *
 * @see components/app/feedback/conversation-client.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APIClientError } from '@/lib/api/client';
import { streamFeedbackTurn } from '@/components/app/feedback/conversation-client';

type Event = Record<string, unknown> & { type: string };
const frame = ({ type, ...data }: Event) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

/** A response whose body yields these chunks, then optionally fails. */
function streamOf(chunks: string[], failAfter = false): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
      if (failAfter) controller.error(new Error('connection reset'));
      else controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const handlers = () => ({ onConversation: vi.fn(), onText: vi.fn(), onReset: vi.fn() });
const BODY = { conversationId: 'conv_1', message: 'Hi.' };

afterEach(() => vi.unstubAllGlobals());

describe('streamFeedbackTurn', () => {
  it('throws the route’s refusal before the stream starts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              error: { code: 'FEEDBACK_TURN_CAP', message: 'Cap.' },
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );

    await expect(
      streamFeedbackTurn(BODY, handlers(), new AbortController().signal)
    ).rejects.toMatchObject({ code: 'FEEDBACK_TURN_CAP', status: 409 });
  });

  it('throws a network failure as one the dialog can show', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))
    );

    const err = await streamFeedbackTurn(BODY, handlers(), new AbortController().signal).catch(
      (e: unknown) => e
    );

    expect(err).toBeInstanceOf(APIClientError);
    expect(err).toMatchObject({ code: 'NETWORK_ERROR', message: 'Failed to fetch' });
  });

  it('reads a stream with no body as stopped', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 200 }))
    );

    expect(await streamFeedbackTurn(BODY, handlers(), new AbortController().signal)).toEqual({
      kind: 'stopped',
    });
  });

  it('passes over another tool’s result, and a summary it cannot read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        streamOf([
          frame({ type: 'start', conversationId: 'conv_1' }),
          frame({
            type: 'capability_result',
            capabilitySlug: 'other_tool',
            result: { success: true },
          }),
          frame({
            type: 'capability_result',
            capabilitySlug: 'propose_feedback_summary',
            result: { success: false, error: { code: 'x', message: 'y' } },
          }),
          frame({ type: 'warning', message: 'Nearly over budget.' }),
          frame({ type: 'content', delta: 'Which part?' }),
          frame({ type: 'done' }),
        ])
      )
    );
    const h = handlers();

    expect(await streamFeedbackTurn(BODY, h, new AbortController().signal)).toEqual({
      kind: 'replied',
    });
    expect(h.onConversation).toHaveBeenCalledWith('conv_1');
    expect(h.onText).toHaveBeenCalledWith('Which part?');
  });

  it('takes the last summary from tool results that arrive together', async () => {
    const proposed = (summary: string) => ({
      capabilitySlug: 'propose_feedback_summary',
      result: { success: true, data: { summary } },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        streamOf([
          frame({
            type: 'capability_results',
            results: [
              proposed('First go.'),
              { capabilitySlug: 'other_tool', result: { success: true } },
              proposed('Second go.'),
            ],
          }),
          frame({ type: 'done' }),
        ])
      )
    );

    expect(await streamFeedbackTurn(BODY, handlers(), new AbortController().signal)).toEqual({
      kind: 'proposed',
      summary: 'Second go.',
    });
  });

  it('reads a last frame the stream ended without its blank line', async () => {
    const last = frame({ type: 'done' }).trimEnd();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamOf([frame({ type: 'content', delta: 'Hello?' }), last]))
    );

    expect(await streamFeedbackTurn(BODY, handlers(), new AbortController().signal)).toEqual({
      kind: 'replied',
    });
  });

  it('reads a stream that ends with no outcome as stopped', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamOf([frame({ type: 'content', delta: 'Hal' })]))
    );

    expect(await streamFeedbackTurn(BODY, handlers(), new AbortController().signal)).toEqual({
      kind: 'stopped',
    });
  });

  it('reads a stream that breaks as stopped', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamOf([frame({ type: 'content', delta: 'Half' })], true))
    );

    expect(await streamFeedbackTurn(BODY, handlers(), new AbortController().signal)).toEqual({
      kind: 'stopped',
    });
  });

  it('rethrows when the dialog closed the stream itself', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        controller.abort();
        return streamOf([frame({ type: 'content', delta: 'Half' })], true);
      })
    );

    await expect(streamFeedbackTurn(BODY, handlers(), controller.signal)).rejects.toThrow(
      'connection reset'
    );
  });
});
