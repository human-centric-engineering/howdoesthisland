/**
 * What a feedback report is about, as the HowDoesThisLand team sees it
 * (t-118): the review with its copy, the rewrite and the conversation.
 *
 * One view for the three pages that show it: the admin's
 * (`/admin/feedback/{id}`), and the writer's two previews, before sending
 * (`/feedback/preview`) and after (`/settings/feedback/{id}/shared`). Each
 * passes what its route answered, and those routes share one builder
 * (`lib/app/feedback/context.ts`), so what the writer is shown is what the
 * team sees.
 *
 * A server component: the review is drawn by `<Report>`, in its `shared`
 * variant (no workspace, author, cost or source, and no controls), from the
 * same loader the review's own page uses, after the conversation and the
 * rewrite, which are short. The part the writer reacted to is outlined.
 */
import { Report } from '@/components/app/report/report';
import { ReportUnreadable } from '@/components/app/report/report-states';
import { KIND_LABEL } from '@/components/app/feedback/schemas';
import { apiReportSource, loadReport, type ReportSource } from '@/lib/app/reports/load';
import {
  reportItemSchema,
  type AdminFeedbackContext,
  type ContextRefusal,
  type FeedbackContextWire,
} from '@/lib/app/feedback/wire';

/** Why there is nothing to show, in the words of whoever is looking. */
const REFUSAL_TEXT: Readonly<Record<'team' | 'writer', Record<ContextRefusal, string>>> = {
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

const time = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/**
 * The review's two answers: the assessment from the context, as a share link
 * serves it, and the model read in process, as the review's own page reads
 * it. The model is IP (t-67) and never travels in the context.
 */
function contextReportSource(review: { assessment: unknown }): ReportSource {
  return {
    assessment: () => Promise.resolve(review.assessment),
    model: (slug, version) => apiReportSource.model(slug, version),
  };
}

/**
 * The CSS that outlines the part reacted to. The section is one of the
 * report's own ids (an enum), and the item is held to the item grammar here
 * (letters, digits, `-` and `_`), so neither can break out of the rule.
 */
function highlightRule(about: FeedbackContextWire['about']): string | null {
  const rules: string[] = [];
  if (about.section) {
    rules.push(
      `[data-feedback-context] #${about.section}{outline:2px solid var(--color-primary);outline-offset:4px}`
    );
  }
  const item = reportItemSchema.safeParse(about.item);
  if (item.success) {
    rules.push(
      `[data-feedback-context] [id="${item.data}"]{background:color-mix(in oklab,var(--color-primary) 12%,transparent)}`
    );
  }
  return rules.length > 0 ? rules.join('') : null;
}

async function ReviewPart({ context }: { context: FeedbackContextWire }) {
  const { review, about } = context;
  if (review.state === 'none') return null;
  if (review.state === 'unavailable') {
    return (
      <p className="text-muted-foreground rounded-md border p-4 text-sm">
        The review is no longer available: it was deleted, the workspace&rsquo;s retention removed
        it, or the writer has left the workspace.
      </p>
    );
  }
  if (review.state === 'not_ready') {
    return (
      <p className="text-muted-foreground rounded-md border p-4 text-sm">
        The review has no report yet: it is still running, or it did not finish.
      </p>
    );
  }
  const load = await loadReport('feedback-context', contextReportSource(review), {
    view: 'feedback-context',
  });
  const rule = highlightRule(about);
  return (
    <div data-feedback-context className="rounded-md border">
      {rule ? <style>{rule}</style> : null}
      {load.kind === 'ready' ? <Report view={load.view} variant="shared" /> : <ReportUnreadable />}
    </div>
  );
}

function RewritePart({ rewrite }: { rewrite: FeedbackContextWire['rewrite'] }) {
  if (rewrite.state === 'none') return null;
  return (
    <section aria-labelledby="context-rewrite" className="space-y-2">
      <h2 id="context-rewrite" className="text-lg font-semibold">
        The rewrite
      </h2>
      {rewrite.state === 'unavailable' ? (
        <p className="text-muted-foreground text-sm">The rewrite is no longer available.</p>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">Focus: {rewrite.focus}</p>
          <div className="rounded-md border p-4 text-sm whitespace-pre-wrap">
            {rewrite.draft || 'The rewrite produced no text.'}
          </div>
        </>
      )}
    </section>
  );
}

function ConversationPart({ conversation }: { conversation: FeedbackContextWire['conversation'] }) {
  if (conversation.state === 'none') return null;
  return (
    <section aria-labelledby="context-conversation" className="space-y-2">
      <h2 id="context-conversation" className="text-lg font-semibold">
        The conversation
      </h2>
      {conversation.state === 'unavailable' ? (
        <p className="text-muted-foreground text-sm">The conversation is no longer available.</p>
      ) : (
        <ol className="space-y-3">
          {conversation.turns.map((turn, i) => (
            <li
              key={i}
              className={
                turn.from === 'writer'
                  ? 'bg-muted ml-8 rounded-md p-3 text-sm'
                  : 'mr-8 rounded-md border p-3 text-sm'
              }
            >
              <p className="text-muted-foreground mb-1 text-xs">
                {turn.from === 'writer' ? 'The writer' : 'The feedback assistant'} ·{' '}
                {time.format(new Date(turn.at))} UTC
              </p>
              <p className="whitespace-pre-wrap">{turn.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** What it is about, in a line. */
function AboutLine({
  about,
  reviewShown,
}: {
  about: FeedbackContextWire['about'];
  reviewShown: boolean;
}) {
  const part = [about.section, about.item].filter(Boolean).join(' · ');
  return (
    <p className="text-sm">
      <span className="font-medium">{KIND_LABEL[about.kind]}</span>
      {part ? (
        <>
          {' '}
          — about <span className="font-mono text-xs">{part}</span>
          {reviewShown ? ', outlined in the review below' : ''}.
        </>
      ) : null}
    </p>
  );
}

export interface FeedbackContextViewProps {
  answer: AdminFeedbackContext;
  /** Who is looking: the team (the inbox), or the writer previewing it. */
  viewer: 'team' | 'writer';
}

export function FeedbackContextView({ answer, viewer }: FeedbackContextViewProps) {
  if (answer.state === 'refused') {
    return (
      <p role="status" className="text-muted-foreground rounded-md border p-6 text-center text-sm">
        {REFUSAL_TEXT[viewer][answer.reason]}
      </p>
    );
  }
  const { context } = answer;
  return (
    <div className="space-y-8">
      <AboutLine about={context.about} reviewShown={context.review.state === 'shown'} />
      {/* The short parts first: the review runs to many screens. */}
      <ConversationPart conversation={context.conversation} />
      <RewritePart rewrite={context.rewrite} />
      <ReviewPart context={context} />
    </div>
  );
}
