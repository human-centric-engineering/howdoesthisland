'use client';

/**
 * Marking a feedback report as a calibration candidate (t-119), on the page
 * that shows what it is about: the team's note on what the judges should
 * have said, and taking the mark off.
 *
 * Marking, and changing the note, is offered only while the team can see the
 * review (`canMark`); the route checks it again. Taking the mark off is
 * always offered, so a mark on a review the writer has since withdrawn can be
 * cleared. The note is the team's own words, never the writer's copy: a case
 * is written by hand in a reviewed PR (`.context/app/calibration.md`).
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { SaveError } from '@/components/forms/form-error';
import { Button } from '@/components/ui/button';
import { ClientDate } from '@/components/ui/client-date';
import { FieldHelp } from '@/components/ui/field-help';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiClient, APIClientError } from '@/lib/api/client';
import { NO_SERVER_FIELDS, useSaveFailure } from '@/lib/hooks/use-save-failure';
import {
  MAX_CALIBRATION_NOTE,
  adminFeedbackCalibrationEndpoint,
  adminFeedbackReportSchema,
  type AdminFeedbackReport,
} from '@/lib/app/feedback/wire';

export interface CandidateFormProps {
  report: AdminFeedbackReport;
}

export function CandidateForm({ report: initial }: CandidateFormProps) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [note, setNote] = useState(initial.calibration?.note ?? '');
  const [saving, setSaving] = useState(false);
  // A new read (a refresh after a refused save) brings the report as it now
  // is, with its version. The draft is kept unless the stored note itself
  // changed: then the conflict was elsewhere (a status change), and saving
  // the draft under the new version undoes nobody's note. When another admin
  // (or erasure) changed the note, the draft gives way to theirs.
  const [readFrom, setReadFrom] = useState(initial);
  if (readFrom !== initial) {
    setReadFrom(initial);
    setReport(initial);
    if ((initial.calibration?.note ?? null) !== (report.calibration?.note ?? null)) {
      setNote(initial.calibration?.note ?? '');
    }
  }
  const save = useSaveFailure({
    fallback: 'The calibration mark could not be saved. Try again in a moment.',
    fields: NO_SERVER_FIELDS,
  });

  const marked = report.calibration !== null;
  const canMark = report.canMarkCandidate;
  const trimmed = note.trim();
  const unchanged = trimmed === (report.calibration?.note ?? '');

  const send = async (action: 'mark' | 'unmark') => {
    setSaving(true);
    try {
      const options = { headers: { 'If-Match': report.version } };
      const endpoint = adminFeedbackCalibrationEndpoint(report.id);
      const answered =
        action === 'mark'
          ? await apiClient.put<unknown>(endpoint, { body: { note: trimmed }, options })
          : await apiClient.delete<unknown>(endpoint, { options });
      const updated = adminFeedbackReportSchema.parse(answered);
      setReport(updated);
      setNote(updated.calibration?.note ?? '');
    } catch (err) {
      save.report(err);
      // Changed since this page read it, or no longer shared: read it again.
      if (
        err instanceof APIClientError &&
        (err.code === 'STALE_RECORD' || err.code === 'REVIEW_NOT_SHARED')
      ) {
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  // Nothing to offer, unless a save was just refused: the section then stays,
  // so the refusal is read (a refreshed report that can no longer be marked
  // would otherwise take the message away with the form).
  if (!marked && !canMark && save.failure === null) return null;

  return (
    <section aria-labelledby="calibration-heading" className="space-y-3 rounded-md border p-4">
      <h2 id="calibration-heading" className="flex items-center gap-1 text-lg font-semibold">
        Calibration candidate{' '}
        <FieldHelp title="What is a calibration candidate?">
          <p>
            A review the writer disputed that could become a case in the calibration set, which
            checks the judges against what a careful reader expects.
          </p>
          <p className="mt-2">
            A candidate holds only your note. A case is written by hand in a reviewed pull request,
            in our own words and to the set&rsquo;s shape, with none of the writer&rsquo;s text.
          </p>
        </FieldHelp>
      </h2>
      {marked && report.calibration ? (
        <p className="text-muted-foreground text-sm">
          Marked <ClientDate date={report.calibration.markedAt} />.
          {report.calibration.stillShared ? null : (
            <span className="text-destructive block font-medium">
              The writer no longer shares this review. Don&rsquo;t make it into a case.
            </span>
          )}
        </p>
      ) : null}
      <form
        method="post"
        aria-label="Calibration candidate"
        noValidate
        className="space-y-2"
        onSubmit={save.submit(async (e) => {
          e?.preventDefault();
          await send('mark');
        })}
      >
        <Label htmlFor="calibration-note" className="flex items-center gap-1">
          What the judges should have said{' '}
          <FieldHelp title="The note">
            <p>
              In your own words: which judge or score was wrong, and what it should have been. For
              example, &ldquo;Ethos should be mid, not low: the credentials are in paragraph
              2.&rdquo; Don&rsquo;t paste the writer&rsquo;s copy. At most {MAX_CALIBRATION_NOTE}{' '}
              characters.
            </p>
            <p className="mt-2">
              The writer receives it if they ask for a copy of their data, so write it as you would
              to them.
            </p>
          </FieldHelp>
        </Label>
        <Textarea
          id="calibration-note"
          rows={3}
          maxLength={MAX_CALIBRATION_NOTE}
          value={note}
          disabled={!canMark}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex gap-2">
          {canMark ? (
            <Button type="submit" size="sm" disabled={saving || trimmed === '' || unchanged}>
              {saving ? 'Saving…' : marked ? 'Save note' : 'Mark as a candidate'}
            </Button>
          ) : null}
          {marked ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={save.submit(async () => {
                await send('unmark');
              })}
            >
              Remove the mark
            </Button>
          ) : null}
        </div>
        <SaveError failure={save.failure} />
      </form>
    </section>
  );
}
