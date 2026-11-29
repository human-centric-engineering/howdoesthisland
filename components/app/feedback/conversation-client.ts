'use client';

/**
 * The feedback dialog's calls for a conversation with the feedback listener
 * (t-116, `.context/app/feedback.md`), apart from the dialog so each is
 * tested on its own.
 *
 * - {@link streamFeedbackTurn}: `POST /api/v1/feedback/conversation`, one
 *   turn, read as it streams.
 * - {@link confirmFeedbackSummary}: the writer confirms the summary, and the
 *   report is stored.
 */
import { APIClientError, apiClient, apiErrorFromResponse } from '@/lib/api/client';
import { parseChatStreamEvent } from '@/components/admin/orchestration/chat/chat-events';
import {
  feedbackReportSchema,
  proposedSummarySchema,
  type ConfirmFeedbackBody,
  type FeedbackReportWire,
  type FeedbackTurnBody,
  PROPOSE_SUMMARY_SLUG,
} from '@/lib/app/feedback/wire';

export const CONVERSATION_ENDPOINT = '/api/v1/feedback/conversation';

export const conversationReportEndpoint = (conversationId: string): string =>
  `${CONVERSATION_ENDPOINT}/${encodeURIComponent(conversationId)}/report`;

export interface TurnHandlers {
  /** The conversation's id, from the turn's first event. */
  onConversation: (conversationId: string) => void;
  /** A piece of the listener's reply, in order. */
  onText: (text: string) => void;
  /** The reply so far is withdrawn (a retry on another provider): clear it. */
  onReset: () => void;
}

export type TurnOutcome =
  /** The listener replied, and waits for the writer. */
  | { kind: 'replied' }
  /** The listener proposed this summary, for the writer to confirm or edit. */
  | { kind: 'proposed'; summary: string }
  /**
   * The conversation cannot go on: a budget refusal, a stream error, or a
   * stream that ended with nothing. The dialog offers the note as written.
   */
  | { kind: 'stopped' };

/** The last summary the listener proposed among these tool results, as an outcome, or `null`. */
function proposalIn(
  results: ReadonlyArray<{ capabilitySlug: string; result: unknown }>
): TurnOutcome | null {
  let summary: string | null = null;
  for (const { capabilitySlug, result } of results) {
    if (capabilitySlug !== PROPOSE_SUMMARY_SLUG) continue;
    const proposal = proposedSummarySchema.safeParse(result);
    if (proposal.success) summary = proposal.data.data.summary;
  }
  return summary === null ? null : { kind: 'proposed', summary };
}

/**
 * Take one turn and read its stream.
 *
 * @throws APIClientError — the route's refusal before the stream started
 *   (404, 409 `FEEDBACK_TURN_CAP`, 429, 503), or a network failure before it
 *   answered
 */
export async function streamFeedbackTurn(
  body: FeedbackTurnBody,
  handlers: TurnHandlers,
  signal: AbortSignal
): Promise<TurnOutcome> {
  let response: Response;
  try {
    response = await fetch(CONVERSATION_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    throw new APIClientError(
      err instanceof Error ? err.message : 'Network request failed',
      'NETWORK_ERROR'
    );
  }
  if (!response.ok) throw await apiErrorFromResponse(response);
  if (!response.body) return { kind: 'stopped' };

  let replied = false;
  /** One block's outcome when it ends the turn, else `null`. */
  const handle = (block: string): TurnOutcome | null => {
    const event = parseChatStreamEvent(block);
    if (!event) return null;
    switch (event.type) {
      case 'start':
        handlers.onConversation(event.conversationId);
        return null;
      case 'content':
        replied = true;
        handlers.onText(event.delta);
        return null;
      case 'content_reset':
        replied = false;
        handlers.onReset();
        return null;
      case 'capability_result':
        return proposalIn([event]);
      // Several tool calls in one reply arrive together: the last proposal stands.
      case 'capability_results':
        return proposalIn(event.results);
      case 'error':
      case 'budget_exceeded_per_turn':
        return { kind: 'stopped' };
      case 'done':
        return replied ? { kind: 'replied' } : { kind: 'stopped' };
      default:
        return null;
    }
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        return (buffer.trim() ? handle(buffer) : null) ?? { kind: 'stopped' };
      }
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const ended = handle(buffer.slice(0, sep));
        buffer = buffer.slice(sep + 2);
        if (ended) return ended;
      }
    }
  } catch (err) {
    // Closed by the reader (the dialog shut): nothing to say.
    if (signal.aborted) throw err;
    return { kind: 'stopped' };
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

/** Store the report, with the summary as the writer confirmed it. */
export async function confirmFeedbackSummary(
  conversationId: string,
  body: ConfirmFeedbackBody
): Promise<FeedbackReportWire> {
  return feedbackReportSchema.parse(
    await apiClient.post<unknown>(conversationReportEndpoint(conversationId), { body })
  );
}
