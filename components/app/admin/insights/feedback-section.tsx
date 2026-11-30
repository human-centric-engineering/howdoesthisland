/**
 * Insights — feedback (t-123): reports sent in the range by kind, status and
 * section, each leading to the feedback inbox with that filter and range.
 */
import Link from 'next/link';
import { InsightsSection, MeterList, type MeterRow } from '@/components/app/admin/insights/parts';
import { ADMIN_FEEDBACK_PATH } from '@/lib/app/feedback/wire';
import type { InsightsFeedback, InsightsRange } from '@/lib/app/insights/wire';

const KIND_LABELS: Record<string, string> = {
  review: 'About a review',
  rewrite: 'About a rewrite',
  request: 'A request',
  bug: 'A bug',
  praise: 'Praise',
  other: 'Other',
};

const STATUS_LABELS: Record<string, string> = {
  new: 'New',
  triaged: 'Triaged',
  actioned: 'Actioned',
  wont_do: 'Won’t do',
};

/** The inbox, filtered to the range and `filter`. */
function inboxHref(range: InsightsRange, filter: Record<string, string> = {}): string {
  const params = new URLSearchParams({ ...filter, from: range.from, to: range.to });
  return `${ADMIN_FEEDBACK_PATH}?${params.toString()}`;
}

/** A section's name: its id, read as words. */
const sectionLabel = (key: string) =>
  key === 'none'
    ? 'No section'
    : key === 'other'
      ? 'A section no longer shown'
      : key[0].toUpperCase() + key.slice(1);

export function FeedbackSection({ feedback }: { feedback: InsightsFeedback }) {
  const { range } = feedback;
  const kinds: MeterRow[] = feedback.byKind.map((k) => ({
    label: KIND_LABELS[k.key] ?? k.key,
    cell: k.count,
    href: inboxHref(range, { kind: k.key }),
  }));
  const statuses: MeterRow[] = feedback.byStatus.map((s) => ({
    label: STATUS_LABELS[s.key] ?? s.key,
    cell: s.count,
    href: inboxHref(range, { status: s.key }),
  }));
  // The inbox filters by a report section, not by none or a retired one.
  const sections: MeterRow[] = feedback.bySection
    .filter((s) => s.count !== 0)
    .map((s) => ({
      label: sectionLabel(s.key),
      cell: s.count,
      ...(s.key === 'none' || s.key === 'other'
        ? {}
        : { href: inboxHref(range, { section: s.key }) }),
    }));

  return (
    <InsightsSection
      id="feedback"
      title="Feedback"
      explanation="What writers told the team in this range, by what it's about, where it stands, and which part of the report it's on. Each figure opens the inbox."
      help={
        <p>
          Counted from the reports as they are now, so a status moves as the team works through
          them. The words of each report are in the inbox, not here.
        </p>
      }
      empty={feedback.total === 0}
      emptyText={
        <>
          No feedback was sent in this range.{' '}
          <Link href={inboxHref(range)} className="underline underline-offset-2">
            Open the inbox
          </Link>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-3">
        <div>
          <h3 className="mb-2 text-sm font-medium">By kind</h3>
          <MeterList label="Feedback by kind" rows={kinds} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">By status</h3>
          <MeterList label="Feedback by status" rows={statuses} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">By report section</h3>
          <MeterList label="Feedback by report section" rows={sections} />
        </div>
      </div>
      <p className="mt-4 text-sm">
        <Link href={inboxHref(range)} className="underline underline-offset-2">
          Open these in the feedback inbox
        </Link>
      </p>
    </InsightsSection>
  );
}
