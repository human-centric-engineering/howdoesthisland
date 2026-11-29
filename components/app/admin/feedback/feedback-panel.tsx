'use client';

/**
 * The feedback inbox's body (t-117): the filters, and every report they let
 * through with what it is about and where it stands, and moving its status.
 *
 * Reads nothing itself: the page passes what `GET /api/v1/admin/feedback`
 * answered. The filters live in the URL, so a filter is a new page read
 * (the page keys this panel by them). A status change answers the report as
 * it now is, and its row shows that in place: it keeps its place under the
 * filters it was listed by until the next filter, so a report just moved does
 * not vanish from under the admin.
 *
 * Never the review's content: the report names its review's framework version
 * and part, and nothing it said (t-118 adds that, behind the writer's
 * agreement).
 */

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { SaveError } from '@/components/forms/form-error';
import { Button } from '@/components/ui/button';
import { ClientDate } from '@/components/ui/client-date';
import { FieldHelp } from '@/components/ui/field-help';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FILTER_KEYS, filterHref } from '@/components/app/admin/feedback/filters';
import { KIND_SHORT } from '@/components/app/feedback/schemas';
import { apiClient, APIClientError } from '@/lib/api/client';
import { NO_SERVER_FIELDS, useSaveFailure } from '@/lib/hooks/use-save-failure';
import {
  ADMIN_FEEDBACK_ENDPOINT,
  ADMIN_FEEDBACK_LIST_LIMIT,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  MAX_FEEDBACK_SEARCH,
  MAX_STATUS_NOTE,
  REPORT_SECTIONS,
  adminFeedbackContextPath,
  adminFeedbackReportSchema,
  type AdminFeedbackList,
  type AdminFeedbackQuery,
  type AdminFeedbackReport,
} from '@/lib/app/feedback/wire';

export const STATUS_TEXT: Readonly<Record<AdminFeedbackReport['status'], string>> = {
  new: 'New',
  triaged: 'Triaged',
  actioned: 'Actioned',
  wont_do: 'Won’t do',
};

/** The route that moves a report's status. */
export function inboxItemEndpoint(id: string): string {
  return `${ADMIN_FEEDBACK_ENDPOINT}/${encodeURIComponent(id)}`;
}

const selectClass = 'border-input bg-background h-9 w-full rounded-md border px-3 text-sm';

function Filters({
  filters,
  frameworkVersions,
}: {
  filters: AdminFeedbackQuery;
  frameworkVersions: AdminFeedbackList['frameworkVersions'];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [draft, setDraft] = useState<AdminFeedbackQuery>(filters);
  const set = (key: keyof AdminFeedbackQuery) => (value: string) =>
    setDraft((d) => ({ ...d, [key]: value || undefined }));

  return (
    // form-method-ignore: a filter form, whose query belongs in the URL
    <form
      role="search"
      aria-label="Filter feedback"
      noValidate
      className="grid gap-4 rounded-md border p-4 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(filterHref(pathname, draft));
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="feedback-kind">Kind</Label>
        <select
          id="feedback-kind"
          className={selectClass}
          value={draft.kind ?? ''}
          onChange={(e) => set('kind')(e.target.value)}
        >
          <option value="">Any kind</option>
          {FEEDBACK_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_SHORT[kind]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-status">Status</Label>
        <select
          id="feedback-status"
          className={selectClass}
          value={draft.status ?? ''}
          onChange={(e) => set('status')(e.target.value)}
        >
          <option value="">Any status</option>
          {FEEDBACK_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_TEXT[status]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-framework" className="flex items-center gap-1">
          Framework version{' '}
          <FieldHelp title="Framework version">
            <p>
              The framework version the review was run with. A report about no review, or about a
              review since deleted, matches only when this is left at any version.
            </p>
          </FieldHelp>
        </Label>
        <select
          id="feedback-framework"
          className={selectClass}
          value={draft.frameworkVersionId ?? ''}
          onChange={(e) => set('frameworkVersionId')(e.target.value)}
        >
          <option value="">Any version</option>
          {/* A version the URL names that is not listed (a typo, or since
              deleted) is still the filter in force, so it is shown. */}
          {draft.frameworkVersionId &&
          !frameworkVersions.some((v) => v.id === draft.frameworkVersionId) ? (
            <option value={draft.frameworkVersionId}>Unknown version</option>
          ) : null}
          {frameworkVersions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-section" className="flex items-center gap-1">
          Section{' '}
          <FieldHelp title="Section of the report">
            <p>
              The part of the review&rsquo;s report the writer reacted to, by its id: the verdict,
              the recommendations, a dimension and so on.
            </p>
          </FieldHelp>
        </Label>
        <select
          id="feedback-section"
          className={selectClass}
          value={draft.section ?? ''}
          onChange={(e) => set('section')(e.target.value)}
        >
          <option value="">Any section</option>
          {REPORT_SECTIONS.map((section) => (
            <option key={section} value={section}>
              {section}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-from" className="flex items-center gap-1">
          Sent from{' '}
          <FieldHelp title="Dates">
            <p>
              Reports sent from the start of &ldquo;Sent from&rdquo; to the end of &ldquo;Sent
              to&rdquo;, both days included. Leave either empty for no limit that way. Days are in
              UTC.
            </p>
          </FieldHelp>
        </Label>
        <Input
          id="feedback-from"
          type="date"
          value={draft.from ?? ''}
          onChange={(e) => set('from')(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-to">Sent to</Label>
        <Input
          id="feedback-to"
          type="date"
          value={draft.to ?? ''}
          onChange={(e) => set('to')(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-candidate" className="flex items-center gap-1">
          Calibration{' '}
          <FieldHelp title="Calibration candidates">
            <p>
              Reports the team marked as a candidate case for the calibration set, with a note on
              what the judges should have said. Mark one from &ldquo;See what it&rsquo;s
              about&rdquo;.
            </p>
          </FieldHelp>
        </Label>
        <select
          id="feedback-candidate"
          className={selectClass}
          value={draft.candidate ?? ''}
          onChange={(e) => set('candidate')(e.target.value)}
        >
          <option value="">Any report</option>
          <option value="yes">Candidates only</option>
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feedback-q">Words</Label>
        <Input
          id="feedback-q"
          placeholder="What the writer wrote, or the summary"
          maxLength={MAX_FEEDBACK_SEARCH}
          value={draft.q ?? ''}
          onChange={(e) => set('q')(e.target.value)}
        />
      </div>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
        <Button type="submit">Filter</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            // Also when the URL has no filters: the page is then not read
            // again, so the form is reset here.
            setDraft({});
            router.push(pathname);
          }}
        >
          Clear
        </Button>
      </div>
    </form>
  );
}

/** What a report is about, in a line or two. */
function Target({ report }: { report: AdminFeedbackReport }) {
  const { review, section, item, rewrite, workspace } = report.target;
  const part = [section, item].filter(Boolean).join(' · ');
  return (
    <div className="space-y-1 text-sm">
      {review.state === 'present' ? (
        <p>Review · {review.frameworkVersion.label}</p>
      ) : review.state === 'unavailable' ? (
        <p className="text-muted-foreground">Review no longer available</p>
      ) : (
        <p className="text-muted-foreground">Not about a review</p>
      )}
      {rewrite === 'present' ? <p>A rewrite of it</p> : null}
      {rewrite === 'unavailable' ? (
        <p className="text-muted-foreground">Rewrite no longer available</p>
      ) : null}
      {part ? <p className="font-mono text-xs">{part}</p> : null}
      <p className="text-muted-foreground text-xs">
        {workspace ? workspace.name : 'Workspace since deleted'}
      </p>
      {report.calibration ? (
        <div className="mt-2 border-l-2 pl-2 text-xs">
          <p className="font-medium">Calibration candidate</p>
          <p className="whitespace-pre-wrap">{report.calibration.note}</p>
          {report.calibration.stillShared ? null : (
            <p className="text-destructive">No longer shared: don&rsquo;t make it into a case</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function StatusForm({
  report,
  onChanged,
}: {
  report: AdminFeedbackReport;
  onChanged: (report: AdminFeedbackReport) => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(report.status);
  const [note, setNote] = useState(report.statusNote ?? '');
  const [saving, setSaving] = useState(false);
  // The report as this form last took it. When a new read brings another
  // version (another admin's save, erasure's scrub, or this form's own), the
  // form takes its status and note: a draft of the old one, sent with the new
  // version's If-Match, would pass the check and undo the change.
  const [takenAt, setTakenAt] = useState(report.version);
  if (takenAt !== report.version) {
    setTakenAt(report.version);
    setStatus(report.status);
    setNote(report.statusNote ?? '');
  }
  const save = useSaveFailure({
    fallback: 'The status could not be saved. Try again in a moment.',
    fields: NO_SERVER_FIELDS,
  });
  const noteEdited = note.trim() !== (report.statusNote ?? '');
  const unchanged = status === report.status && !noteEdited;

  const submit = async () => {
    setSaving(true);
    try {
      const updated = adminFeedbackReportSchema.parse(
        await apiClient.patch<unknown>(inboxItemEndpoint(report.id), {
          // The note only when it was edited, so a status change never writes
          // back the copy this page loaded. If-Match refuses either once the
          // report has moved on (another admin, or erasure scrubbing the note).
          body: { status, ...(noteEdited ? { note: note.trim() || null } : {}) },
          options: { headers: { 'If-Match': report.version } },
        })
      );
      setNote(updated.statusNote ?? '');
      onChanged(updated);
    } catch (err) {
      save.report(err);
      // Changed since this page read it: read it again, so the row shows
      // what changed and the next save carries the current version.
      if (err instanceof APIClientError && err.code === 'STALE_RECORD') router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const statusId = `feedback-status-${report.id}`;
  const noteId = `feedback-note-${report.id}`;
  return (
    <form
      method="post"
      aria-label="Change status"
      noValidate
      className="space-y-2"
      onSubmit={save.submit(async (e) => {
        e?.preventDefault();
        await submit();
      })}
    >
      <Label htmlFor={statusId} className="sr-only">
        Status
      </Label>
      <select
        id={statusId}
        className={selectClass}
        value={status}
        onChange={(e) => {
          const next = FEEDBACK_STATUSES.find((s) => s === e.target.value);
          if (next) setStatus(next);
        }}
      >
        {FEEDBACK_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_TEXT[s]}
          </option>
        ))}
      </select>
      {report.statusChangedAt ? (
        <p className="text-muted-foreground text-xs">
          {STATUS_TEXT[report.status]} since <ClientDate date={report.statusChangedAt} />
        </p>
      ) : null}
      <Label htmlFor={noteId} className="flex items-center gap-1 text-xs">
        Note{' '}
        <FieldHelp title="The team’s note">
          <p>
            Optional: why it has this status, or what was done. Leave it empty to clear it. At most{' '}
            {MAX_STATUS_NOTE} characters.
          </p>
          <p className="mt-2">
            The writer receives it if they ask for a copy of their data, so write it as you would to
            them.
          </p>
        </FieldHelp>
      </Label>
      <Textarea
        id={noteId}
        rows={2}
        maxLength={MAX_STATUS_NOTE}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button type="submit" size="sm" disabled={saving || unchanged}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
      <SaveError failure={save.failure} />
    </form>
  );
}

export interface FeedbackPanelProps {
  initial: AdminFeedbackList;
  filters: AdminFeedbackQuery;
}

export function FeedbackPanel({ initial, filters }: FeedbackPanelProps) {
  const [reports, setReports] = useState(initial.reports);
  // A new read of the same filters (Filter pressed again, a refresh) keeps the
  // panel mounted, so take its rows when they arrive.
  const [readFrom, setReadFrom] = useState(initial);
  if (readFrom !== initial) {
    setReadFrom(initial);
    setReports(initial.reports);
  }
  const filtered = FILTER_KEYS.some((key) => filters[key]);

  return (
    <div className="space-y-6">
      <Filters filters={filters} frameworkVersions={initial.frameworkVersions} />

      {reports.length === 0 ? (
        <p className="text-muted-foreground rounded-md border p-6 text-center text-sm">
          {filtered ? 'No report matches these filters.' : 'No feedback yet.'}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Sent</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>What they said</TableHead>
              <TableHead>About</TableHead>
              <TableHead>Writer&rsquo;s agreement</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.map((report) => (
              <TableRow key={report.id} className="align-top">
                <TableCell className="text-sm whitespace-nowrap">
                  <ClientDate date={report.createdAt} />
                </TableCell>
                <TableCell>{KIND_SHORT[report.kind]}</TableCell>
                <TableCell className="max-w-md space-y-2 text-sm whitespace-pre-wrap">
                  <p>{report.message}</p>
                  {report.summary ? (
                    <p className="text-muted-foreground border-l-2 pl-2">
                      <span className="font-medium">Summary: </span>
                      {report.summary}
                    </p>
                  ) : null}
                  {/* The conversation itself is the writer's: the team sees it only
                      with their agreement, under "See what it's about" (t-118). */}
                  {report.conversationId ? (
                    <p className="text-muted-foreground text-xs">Sent after a conversation</p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Target report={report} />
                </TableCell>
                <TableCell className="text-sm">
                  {report.contextAccess ? (
                    <>
                      Granted
                      <Link
                        href={adminFeedbackContextPath(report.id)}
                        className="text-primary block text-xs underline-offset-4 hover:underline"
                      >
                        See what it&rsquo;s about
                      </Link>
                    </>
                  ) : (
                    'Not granted'
                  )}
                </TableCell>
                <TableCell className="min-w-56">
                  <StatusForm
                    report={report}
                    onChanged={(updated) =>
                      setReports((rows) => rows.map((r) => (r.id === updated.id ? updated : r)))
                    }
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {initial.truncated ? (
        <p className="text-muted-foreground text-sm">
          Showing the newest {ADMIN_FEEDBACK_LIST_LIMIT}. Filter to narrow the list.
        </p>
      ) : null}
    </div>
  );
}
