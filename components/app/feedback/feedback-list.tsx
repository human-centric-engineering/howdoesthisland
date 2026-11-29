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
 */
import { useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useSaveFailure } from '@/lib/hooks/use-save-failure';
import { feedbackReportSchema, type FeedbackReportWire } from '@/lib/app/feedback/wire';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ClientDate } from '@/components/ui/client-date';
import { FieldHelp } from '@/components/ui/field-help';
import { SaveError } from '@/components/forms/form-error';
import { FEEDBACK_PAGE, KIND_SHORT, feedbackItemEndpoint } from '@/components/app/feedback/schemas';

const STATUS_LABEL: Readonly<Record<FeedbackReportWire['status'], string>> = {
  new: 'Not read yet',
  triaged: 'Read',
  actioned: 'Acted on',
  wont_do: 'Read, not acted on',
};

/** The first words of a note, to name its report in a refusal. */
const opening = (message: string): string =>
  message.length > 40 ? `${message.slice(0, 40).trimEnd()}…` : message;

export function FeedbackList({ initialReports }: { initialReports: FeedbackReportWire[] }) {
  const [reports, setReports] = useState(initialReports);
  /** The reports whose change is in flight: each switch waits on its own. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const save = useSaveFailure({ fallback: 'That could not be changed. Try again in a moment.' });

  const setAccess = async (report: FeedbackReportWire, reviewAccess: boolean) => {
    save.clear();
    setBusy((ids) => new Set(ids).add(report.id));
    try {
      const updated = feedbackReportSchema.parse(
        await apiClient.patch<unknown>(feedbackItemEndpoint(report.id), {
          body: { reviewAccess },
        })
      );
      setReports((list) => list.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      save.report(err, `Couldn’t change “${opening(report.message)}”`);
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
      <ul className="divide-y rounded-md border">
        {reports.map((r) => {
          const switchId = `feedback-access-${r.id}`;
          return (
            <li key={r.id} className="space-y-2 p-4" data-testid="feedback-row">
              <p className="text-muted-foreground flex flex-wrap gap-x-2 font-mono text-xs uppercase">
                <span>{KIND_SHORT[r.kind]}</span>
                <span aria-hidden="true">·</span>
                <ClientDate date={r.createdAt} />
                <span aria-hidden="true">·</span>
                <span>{STATUS_LABEL[r.status]}</span>
              </p>
              <p className="whitespace-pre-wrap">{r.summary ?? r.message}</p>
              {r.assessmentId ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <Link
                    href={`/assessments/${encodeURIComponent(r.assessmentId)}`}
                    className="underline"
                  >
                    The review it is about
                  </Link>
                  <div className="flex items-center gap-2">
                    <Switch
                      id={switchId}
                      checked={r.reviewAccess}
                      disabled={busy.has(r.id)}
                      onCheckedChange={(on) => void setAccess(r, on)}
                    />
                    <Label htmlFor={switchId} className="font-normal">
                      The team may look at this review
                    </Label>
                    <FieldHelp
                      title="Letting the team look at this review"
                      ariaLabel="About review access"
                    >
                      On, the HowDoesThisLand team may open the review, your copy and its report, to
                      understand your note. Off, they read your note and nothing else. Turn it on
                      from the workspace the review is in.
                    </FieldHelp>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
