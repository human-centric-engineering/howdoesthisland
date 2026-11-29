'use client';

/**
 * Your feedback (t-115): what the writer has sent, newest first, from
 * `GET /api/v1/feedback` (one call, read by the page), with the switch that
 * grants or withdraws the team's access to the review behind each
 * (`PATCH /api/v1/feedback/{id}`, t-114).
 *
 * A grant is asked in the review's own workspace; from another, or for a
 * review since deleted, the route refuses (409), and its words are shown
 * above the list, naming the report. Withdrawing works from anywhere.
 *
 * The list spans every workspace, but a review opens only in its own, so
 * "The review it is about" links only where the writer is now; elsewhere the
 * row names the workspace to switch to, or says they have left it.
 */
import { useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useSaveFailure } from '@/lib/hooks/use-save-failure';
import {
  MAX_LISTED_REPORTS,
  feedbackReportSchema,
  yourFeedbackSharedPath,
  type FeedbackReportWire,
} from '@/lib/app/feedback/wire';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ClientDate } from '@/components/ui/client-date';
import { FieldHelp } from '@/components/ui/field-help';
import { SaveError } from '@/components/forms/form-error';
import {
  FEEDBACK_PAGE,
  KIND_SHORT,
  SHOW_WHAT_THEY_SEE,
  contextAccessLabel,
  feedbackItemEndpoint,
} from '@/components/app/feedback/schemas';

const STATUS_LABEL: Readonly<Record<FeedbackReportWire['status'], string>> = {
  new: 'Not read yet',
  triaged: 'Read',
  actioned: 'Acted on',
  wont_do: 'Read, not acted on',
};

/** What a row shows of a report: the summary the writer confirmed, else what they wrote. */
const shownText = (r: FeedbackReportWire): string => r.summary ?? r.message;

/** The first words of what a row shows, to name its report in a refusal. Cut by character, never mid-emoji. */
function opening(text: string): string {
  const chars = Array.from(text);
  return chars.length > 40 ? `${chars.slice(0, 40).join('').trimEnd()}…` : text;
}

/** One of the writer's workspaces, as `GET /api/v1/orgs` lists them. */
export interface FeedbackWorkspace {
  id: string;
  name: string;
  status: 'ACTIVE' | 'SUSPENDED';
  active: boolean;
}

/**
 * Where a report's review can be opened from, for the writer now. Only
 * `here` can grant the team access: the route refuses a grant from any other
 * workspace (409), so the switch turns on only there. It turns off anywhere.
 */
type ReviewPlace =
  | { kind: 'here' }
  | { kind: 'elsewhere'; name: string }
  | { kind: 'suspended'; name: string }
  | { kind: 'left' };

function placeOf(
  report: FeedbackReportWire,
  workspaces: readonly FeedbackWorkspace[] | null
): ReviewPlace {
  // One workspace, or the list could not be read: every review is linked.
  if (!workspaces) return { kind: 'here' };
  const sentFrom = workspaces.find((w) => w.id === report.workspaceId);
  if (!sentFrom) return { kind: 'left' };
  if (sentFrom.active) return { kind: 'here' };
  // A suspended workspace refuses the switch, so the row does not suggest it.
  return sentFrom.status === 'SUSPENDED'
    ? { kind: 'suspended', name: sentFrom.name }
    : { kind: 'elsewhere', name: sentFrom.name };
}

export function FeedbackList({
  initialReports,
  workspaces = null,
}: {
  initialReports: FeedbackReportWire[];
  /** The writer's workspaces in a multi-workspace install; `null` links every review. */
  workspaces?: readonly FeedbackWorkspace[] | null;
}) {
  const [reports, setReports] = useState(initialReports);
  /** The reports whose change is in flight: each switch waits on its own. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const save = useSaveFailure({ fallback: 'That could not be changed. Try again in a moment.' });
  /**
   * The report the refusal shown is about. Switches on different rows run at
   * once, so another row's change leaves it shown; only its own row's next
   * change clears it.
   */
  const [failedFor, setFailedFor] = useState<string | null>(null);

  const setAccess = async (report: FeedbackReportWire, contextAccess: boolean) => {
    if (failedFor === null || failedFor === report.id) {
      save.clear();
      setFailedFor(null);
    }
    setBusy((ids) => new Set(ids).add(report.id));
    try {
      const updated = feedbackReportSchema.parse(
        await apiClient.patch<unknown>(feedbackItemEndpoint(report.id), {
          body: { contextAccess },
        })
      );
      setReports((list) => list.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      save.report(err, `Couldn’t change “${opening(shownText(report))}”`);
      setFailedFor(report.id);
    } finally {
      setBusy((ids) => {
        const next = new Set(ids);
        next.delete(report.id);
        return next;
      });
    }
  };

  if (reports.length === 0) {
    return (
      <p className="text-muted-foreground">
        You have not sent any feedback yet. Use &ldquo;Doesn&rsquo;t land with me&rdquo; on a
        report, or{' '}
        <Link href={FEEDBACK_PAGE} className="underline">
          send feedback
        </Link>{' '}
        about anything else.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <SaveError failure={save.failure} />
      {initialReports.length >= MAX_LISTED_REPORTS ? (
        <p className="text-muted-foreground text-sm">
          Showing the {MAX_LISTED_REPORTS} you sent most recently.
        </p>
      ) : null}
      <ul className="divide-y rounded-md border">
        {reports.map((r) => {
          const switchId = `feedback-access-${r.id}`;
          const place = placeOf(r, workspaces);
          return (
            <li key={r.id} className="space-y-2 p-4" data-testid="feedback-row">
              <p className="text-muted-foreground flex flex-wrap gap-x-2 font-mono text-xs uppercase">
                <span>{KIND_SHORT[r.kind]}</span>
                <span aria-hidden="true">·</span>
                <ClientDate date={r.createdAt} />
                <span aria-hidden="true">·</span>
                <span>{STATUS_LABEL[r.status]}</span>
              </p>
              <p className="whitespace-pre-wrap">{shownText(r)}</p>
              {r.assessmentId || r.conversationId ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  {r.assessmentId ? (
                    <ReviewLink assessmentId={r.assessmentId} place={place} />
                  ) : null}
                  <div className="flex items-center gap-2">
                    <Switch
                      id={switchId}
                      checked={r.contextAccess}
                      // On, it can always be turned off. Off, a report naming a
                      // review only where a grant can work; one with only a
                      // conversation from anywhere (t-118).
                      disabled={
                        busy.has(r.id) ||
                        (!r.contextAccess && r.assessmentId !== null && place.kind !== 'here')
                      }
                      onCheckedChange={(on) => void setAccess(r, on)}
                    />
                    <Label htmlFor={switchId} className="font-normal">
                      {contextAccessLabel({
                        review: r.assessmentId !== null,
                        conversation: r.conversationId !== null,
                      })}
                    </Label>
                    <FieldHelp
                      title="Letting the team see this"
                      ariaLabel="About the team’s access"
                    >
                      On, the HowDoesThisLand team may see what this feedback is about
                      {r.assessmentId ? ': the review, your copy and its report' : ''}
                      {r.conversationId
                        ? r.assessmentId
                          ? ', and the conversation'
                          : ': the conversation'
                        : ''}
                      , to understand your note. Off, they read your note and nothing else.
                      {r.assessmentId ? ' Turn it on from the workspace the review is in.' : ''}
                    </FieldHelp>
                  </div>
                  <Link href={yourFeedbackSharedPath(r.id)} className="underline">
                    {SHOW_WHAT_THEY_SEE}
                  </Link>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "The review it is about": a link where it opens, otherwise where it is. */
function ReviewLink({ assessmentId, place }: { assessmentId: string; place: ReviewPlace }) {
  if (place.kind === 'here') {
    return (
      <Link href={`/assessments/${encodeURIComponent(assessmentId)}`} className="underline">
        The review it is about
      </Link>
    );
  }
  return (
    <span className="text-muted-foreground">
      {place.kind === 'elsewhere'
        ? `The review is in ${place.name}. Switch to that workspace to open it.`
        : place.kind === 'suspended'
          ? `The review is in ${place.name}, which is suspended.`
          : 'The review is in a workspace you have left.'}
    </span>
  );
}
