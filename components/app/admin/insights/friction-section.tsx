/**
 * Insights — friction (t-123): where reviews and rewrites fail, are refused,
 * or are thrown away.
 */
import {
  CellText,
  InsightsSection,
  MeterList,
  allNought,
} from '@/components/app/admin/insights/parts';
import type { InsightsFriction } from '@/lib/app/insights/wire';

function CodeTable({ caption, rows }: { caption: string; rows: InsightsFriction['reviewErrors'] }) {
  if (rows.length === 0) return null;
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-sm font-medium">{caption}</caption>
      <tbody>
        {rows.map((row) => (
          <tr key={row.code} className="border-b last:border-0">
            <th scope="row" className="py-1 text-left font-mono text-xs font-normal">
              {row.code}
            </th>
            <td className="py-1 text-right tabular-nums">
              <CellText cell={row.count} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FrictionSection({ friction: f }: { friction: InsightsFriction }) {
  const counted = [
    f.refusals.reviewCredits,
    f.refusals.reviewBudget,
    f.refusals.rewriteCredits,
    f.refusals.rewriteBudget,
    f.intakeRefused,
    f.deleted.running,
    f.deleted.soon,
    f.deleted.later,
    f.keptNowhere,
    f.coaching.started,
  ];
  return (
    <InsightsSection
      id="friction"
      title="Friction"
      explanation="Where things go wrong: reviews that fail or are cancelled, requests refused, files intake can't read, and results people throw away."
      help={
        <>
          <p>
            Refused for credits or budget means the request was turned down as it was made. A review
            refused later, once it reached the front of the queue, is a failed review with that code
            instead.
          </p>
          <p className="mt-2">
            Deleted soon means within ten minutes of its report being ready: long enough to read it,
            short enough that it was this result they didn&rsquo;t want. Kept nowhere is a review
            run with storing turned off. Intake refusals aren&rsquo;t broken down by reason.
          </p>
        </>
      }
      empty={allNought([f.reviews.total, f.rewrites.total, ...counted])}
      emptyText="Nothing failed, was refused or was thrown away in this range."
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-medium">How reviews ended</h3>
          <MeterList
            label="How reviews ended"
            rows={[
              { label: 'Completed', cell: f.reviews.completed },
              { label: 'Partly completed', cell: f.reviews.partial },
              { label: 'Failed', cell: f.reviews.failed },
              { label: 'Cancelled', cell: f.reviews.cancelled },
            ]}
          />
          <p className="text-muted-foreground mt-2 text-xs">
            <CellText cell={f.reviews.withJudgeFailures} /> of <CellText cell={f.reviews.total} />{' '}
            reviews had a judge fail (
            <CellText cell={f.reviews.judgeFailures} /> judge failures in all).{' '}
            <CellText cell={f.rewrites.failed} /> of <CellText cell={f.rewrites.total} /> rewrites
            failed.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Refused, deleted or not kept</h3>
          <MeterList
            label="Refused, deleted or not kept"
            rows={[
              { label: 'Review refused: credits', cell: f.refusals.reviewCredits },
              { label: 'Review refused: budget', cell: f.refusals.reviewBudget },
              { label: 'Rewrite refused: credits', cell: f.refusals.rewriteCredits },
              { label: 'Rewrite refused: budget', cell: f.refusals.rewriteBudget },
              { label: 'File or page refused', cell: f.intakeRefused },
              { label: 'Deleted while running', cell: f.deleted.running },
              { label: 'Deleted soon after', cell: f.deleted.soon },
              { label: 'Deleted later', cell: f.deleted.later },
              { label: 'Kept nowhere', cell: f.keptNowhere },
            ]}
          />
        </div>
        <CodeTable caption="Failed reviews by code" rows={f.reviewErrors} />
        <CodeTable caption="Failed rewrites by code" rows={f.rewriteErrors} />
        <p className="text-muted-foreground text-xs md:col-span-2">
          Coaching started: <CellText cell={f.coaching.started} />; rewrites made after coaching:{' '}
          <CellText cell={f.coaching.coachedRewrites} />. Coaching starts will be counted once the
          coaching conversation is built.
        </p>
      </div>
    </InsightsSection>
  );
}
