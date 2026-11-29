'use client';

/**
 * Talking a note through (t-116, `.context/app/feedback.md`): the feedback
 * form's "Talk it through first" turns into a short conversation with the
 * feedback listener, which asks two or three follow-ups and then proposes a
 * summary. The writer confirms it as it is or edits it, and only then is the
 * report stored, with the summary and the conversation linked.
 *
 * The note as written can be sent at any point. When the conversation cannot
 * go on (the turn cap, the listener's budget, a stream that breaks, or the
 * listener not being there at all), that is what the dialog offers.
 *
 * The first turn starts once, on mount, behind a ref: React's development
 * double-mount would otherwise start two conversations. A turn is not
 * aborted when the dialog closes: the listener finishes the reply it is
 * writing, which is at most one turn's spend, and nothing is stored.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { APIClientError, apiClient } from '@/lib/api/client';
import { useSaveFailure } from '@/lib/hooks/use-save-failure';
import {
  FEEDBACK_TURN_CAP,
  MAX_FEEDBACK_SUMMARY,
  MAX_FEEDBACK_TURN,
  type FeedbackTurnBody,
} from '@/lib/app/feedback/wire';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FieldHelp } from '@/components/ui/field-help';
import { SaveError } from '@/components/forms/form-error';
import {
  FEEDBACK_ENDPOINT,
  SHOW_WHAT_THEY_SEE,
  contextAccessLabel,
  feedbackBody,
  previewHref,
  type FeedbackAbout,
  type FeedbackDraft,
} from '@/components/app/feedback/schemas';
import {
  confirmFeedbackSummary,
  streamFeedbackTurn,
  type TurnOutcome,
} from '@/components/app/feedback/conversation-client';

interface Turn {
  from: 'writer' | 'listener';
  text: string;
}

type Phase =
  /** The listener is replying. */
  | 'listening'
  /** The listener asked; the writer's turn. */
  | 'waiting'
  /** The listener proposed a summary, for the writer to confirm or edit. */
  | 'proposed'
  /** It cannot go on: only the note as written can be sent. */
  | 'stopped';

/**
 * A refusal worth sending again: a rate limit, which the route answers
 * before anything is stored. Not a network failure: the request may have
 * reached the server, which would then hold the reply twice.
 */
function isRetryable(err: unknown): boolean {
  return err instanceof APIClientError && err.status === 429;
}

/** A refusal's words as a sentence: a route's message may end without a full stop. */
function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function FeedbackConversation({
  draft,
  about,
  idPrefix,
  onSent,
  onSendingChange,
  onBack,
}: {
  draft: FeedbackDraft;
  about: FeedbackAbout | null;
  /** Prefixes the fields' ids, as the form's do. */
  idPrefix: string;
  /** Called once the report is stored, either way. */
  onSent: () => void;
  /** Told when a send starts and ends, as the form tells it. */
  onSendingChange?: (sending: boolean) => void;
  /**
   * Back to the form, its answers as they were: to change the note or its
   * kind. The conversation is left as it is, and archived when the next starts.
   */
  onBack: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([{ from: 'writer', text: draft.message.trim() }]);
  const [phase, setPhase] = useState<Phase>('listening');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [summary, setSummary] = useState('');
  // Off here whatever the form said: there it covered the review and the copy,
  // here it covers the conversation too, so it is asked afresh rather than
  // carried over to more than the writer agreed to (t-118).
  const [contextAccess, setContextAccess] = useState(false);
  const [isSending, setIsSending] = useState(false);
  /** Why it stopped, in the route's words when it said. */
  const [stopNote, setStopNote] = useState<string | null>(null);
  /** Why the writer's last reply is back in the box, unsent. */
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const save = useSaveFailure({
    fallback: 'Your feedback could not be sent. Try again in a moment.',
  });
  const started = useRef(false);
  /** The writer's turns taken, the note included: the route's cap, counted here too. */
  const writerTurns = turns.filter((t) => t.from === 'writer').length;

  const sending = (on: boolean) => {
    setIsSending(on);
    onSendingChange?.(on);
  };

  const takeTurn = async (body: FeedbackTurnBody) => {
    setRetryNote(null);
    setPhase('listening');
    setTurns((list) => [...list, { from: 'listener', text: '' }]);
    const appendToReply = (update: (text: string) => string) =>
      setTurns((list) => {
        const last = list[list.length - 1];
        if (!last || last.from !== 'listener') return list;
        return [...list.slice(0, -1), { from: 'listener', text: update(last.text) }];
      });
    let outcome: TurnOutcome;
    try {
      outcome = await streamFeedbackTurn(
        body,
        {
          onConversation: setConversationId,
          onText: (text) => appendToReply((so) => so + text),
          onReset: () => appendToReply(() => ''),
        },
        new AbortController().signal
      );
    } catch (err) {
      // A reply refused for now (a rate limit, the network) is the writer's to
      // send again: take it back off the transcript, which the server never
      // stored, and put it back in the box.
      if ('conversationId' in body && isRetryable(err)) {
        setTurns((list) => list.slice(0, -2));
        setReply(body.message);
        setRetryNote('That reply didn’t go. Send it again in a moment.');
        setPhase('waiting');
        return;
      }
      setStopNote(err instanceof Error && err.message ? err.message : null);
      outcome = { kind: 'stopped' };
    }
    // A listener turn with nothing said (a proposal, or a stop) leaves no bubble.
    setTurns((list) => {
      const last = list[list.length - 1];
      return last?.from === 'listener' && !last.text.trim() ? list.slice(0, -1) : list;
    });
    if (outcome.kind === 'proposed') {
      setSummary(outcome.summary);
      setPhase('proposed');
    } else {
      setPhase(outcome.kind === 'replied' ? 'waiting' : 'stopped');
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The team's access waits for the confirmation; the draft is what the note is about.
    const { contextAccess: _later, ...rest } = feedbackBody(draft, about);
    void takeTurn({ draft: rest });
    // Once, on mount: `draft` and `about` are the form's, fixed for this conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendReply = () => {
    const text = reply.trim();
    // Not while a send is storing the report: a turn then would be paid for and unread.
    if (!text || !conversationId || isSending) return;
    setTurns((list) => [...list, { from: 'writer', text }]);
    setReply('');
    void takeTurn({ conversationId, message: text });
  };

  const send = async (store: () => Promise<unknown>) => {
    save.clear();
    sending(true);
    try {
      await store();
    } catch (err) {
      save.report(err);
      sending(false);
      return;
    }
    // Stored from here: nothing below may read as a failed send.
    sending(false);
    onSent();
  };

  const sendAsWritten = () =>
    send(() =>
      apiClient.post<unknown>(FEEDBACK_ENDPOINT, {
        // Without the conversation, so the form's agreement to the review and
        // copy stands, or this one, which covers them too.
        body: feedbackBody(
          { ...draft, contextAccess: draft.contextAccess || contextAccess },
          about
        ),
      })
    );

  const sendWithSummary = () => {
    if (!conversationId) return;
    void send(() =>
      confirmFeedbackSummary(conversationId, {
        summary: summary.trim(),
        // The conversation is always something to share, review or not (t-118).
        contextAccess,
      })
    );
  };

  const outOfTurns = writerTurns >= FEEDBACK_TURN_CAP;
  /**
   * The summary panel: while a proposal waits, and still once the
   * conversation cannot go on, so a summary the writer could have confirmed
   * is not lost to a later turn that failed (an archived conversation can
   * still be confirmed).
   */
  const ended = phase === 'stopped' || (phase === 'waiting' && outOfTurns);
  const showSummary = phase === 'proposed' || (ended && summary.trim() !== '');
  const replyId = `${idPrefix}-reply`;
  const summaryId = `${idPrefix}-summary`;
  const accessId = `${idPrefix}-summary-review-access`;

  return (
    <div className="space-y-4">
      <ol className="max-h-80 space-y-3 overflow-y-auto" aria-label="Your conversation">
        {/* A reply not yet begun draws nothing: "Listening…" says it is coming. */}
        {turns.map((turn, i) =>
          turn.from === 'listener' && !turn.text ? null : (
            <li
              key={i}
              className={
                turn.from === 'writer'
                  ? 'bg-muted ml-8 rounded-md p-3 text-sm whitespace-pre-wrap'
                  : 'mr-8 rounded-md border p-3 text-sm whitespace-pre-wrap'
              }
            >
              <span className="sr-only">{turn.from === 'writer' ? 'You: ' : 'The listener: '}</span>
              {turn.text}
            </li>
          )
        )}
      </ol>
      <div aria-live="polite" className="text-muted-foreground text-sm">
        {phase === 'listening' ? (
          <p className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Listening…
          </p>
        ) : null}
        {phase === 'stopped' ? (
          <p>
            {sentence(stopNote ?? 'The conversation can’t go on just now.')} You can still send your
            note as you wrote it.
          </p>
        ) : null}
      </div>

      {showSummary ? (
        <div className="space-y-3 rounded-md border p-4">
          <div className="flex items-center gap-1">
            <Label htmlFor={summaryId}>The summary the team will read</Label>
            <FieldHelp title="The summary" ariaLabel="About the summary">
              <p>
                What the listener took from what you said. Change anything that is not what you
                mean: the team reads it beside your note, exactly as you send it.
              </p>
            </FieldHelp>
          </div>
          <Textarea
            id={summaryId}
            rows={4}
            maxLength={MAX_FEEDBACK_SUMMARY}
            value={summary}
            disabled={isSending}
            onChange={(e) => setSummary(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Checkbox
              id={accessId}
              checked={contextAccess}
              disabled={isSending}
              onCheckedChange={(on) => setContextAccess(on === true)}
            />
            <Label htmlFor={accessId} className="font-normal">
              {contextAccessLabel({ review: about !== null, conversation: true })}
            </Label>
            <FieldHelp title="Letting the team see this" ariaLabel="About the team’s access">
              <p>
                On, the HowDoesThisLand team may see this conversation
                {about ? ', and the review, your copy and its report' : ''}, to understand what you
                mean. Off, they read your note and the summary, and nothing else. Whatever you said
                in the conversation, this is what counts.
              </p>
              <p className="mt-2">
                It is off unless you turn it on, and you can withdraw it in Your feedback under
                Settings.
              </p>
            </FieldHelp>
            {conversationId ? (
              <a
                href={previewHref({ conversationId })}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary ml-auto text-sm underline-offset-4 hover:underline"
              >
                {SHOW_WHAT_THEY_SEE}
              </a>
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {outOfTurns || ended ? null : (
              <Button
                type="button"
                variant="outline"
                disabled={isSending}
                onClick={() => setPhase('waiting')}
              >
                Keep talking
              </Button>
            )}
            <Button type="button" disabled={isSending || !summary.trim()} onClick={sendWithSummary}>
              {isSending ? 'Sending…' : 'Send with this summary'}
            </Button>
          </div>
        </div>
      ) : null}

      {phase === 'waiting' ? (
        outOfTurns ? (
          <p className="text-muted-foreground text-sm">
            That is as far as this conversation goes. Send your note as you wrote it.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label htmlFor={replyId}>Your reply</Label>
              <FieldHelp title="Your reply" ariaLabel="About your reply">
                <p>
                  Answer the listener in your own words. It reads only this conversation, and asks
                  at most a few questions before it writes a summary for you to check. You can take
                  up to {FEEDBACK_TURN_CAP} turns, your note included.
                </p>
              </FieldHelp>
            </div>
            <Textarea
              id={replyId}
              rows={3}
              maxLength={MAX_FEEDBACK_TURN}
              value={reply}
              disabled={isSending}
              onChange={(e) => setReply(e.target.value)}
            />
            <div className="flex justify-end">
              <Button type="button" disabled={isSending || !reply.trim()} onClick={sendReply}>
                Reply
              </Button>
            </div>
            {retryNote ? (
              <p role="status" className="text-muted-foreground text-sm">
                {retryNote}
              </p>
            ) : null}
          </div>
        )
      ) : null}

      <SaveError failure={save.failure} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={isSending || phase === 'listening'}
          onClick={onBack}
        >
          Back to my note
        </Button>
        <Button
          type="button"
          variant={phase === 'stopped' || outOfTurns ? 'default' : 'outline'}
          disabled={isSending}
          onClick={() => void sendAsWritten()}
        >
          Send my note as written
        </Button>
      </div>
    </div>
  );
}
