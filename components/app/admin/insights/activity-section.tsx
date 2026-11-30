/**
 * Insights — activity (t-123): reviews per day by kind, the ways in, and the
 * range's other actions, with free review codes beside the ways in.
 */
import { ActivityChart } from '@/components/app/admin/insights/activity-chart';
import {
  InsightsSection,
  MeterList,
  REVIEW_KIND_LABELS,
  StatTile,
  allNought,
} from '@/components/app/admin/insights/parts';
import { REVIEW_KINDS, type InsightsActivity } from '@/lib/app/insights/wire';

/** Every count in the range's totals. */
function totalsCells(t: InsightsActivity['totals']) {
  return [
    ...REVIEW_KINDS.map((k) => t.reviews[k]),
    t.waysIn.app,
    t.waysIn.api,
    t.waysIn.mcp,
    t.codeRedemptions,
    t.rewrites,
    t.comparisons,
    t.batches,
    t.shares,
    t.coachingStarted,
    t.quickScans.signedIn,
    t.quickScans.signedOut,
    t.reportsOpened,
    t.pdfsDownloaded,
  ];
}

export function ActivitySection({ activity }: { activity: InsightsActivity }) {
  const t = activity.totals;
  return (
    <InsightsSection
      id="activity"
      title="Activity"
      explanation="What people did each day: reviews by kind, how they asked for them, and what they did with the results."
      help={
        <>
          <p>
            Quick and Full are the review profiles; Focused is a catalogue group or the
            writer&rsquo;s own choice of judges. A review run for a comparison or a batch counts
            there instead, once per draft or item.
          </p>
          <p className="mt-2">
            Free review codes give credits, which are pooled, so a code is not a way in: redeemed
            codes are shown beside the ways in. Quick scans are counted across the whole service,
            with and without an account.
          </p>
        </>
      }
      empty={allNought(totalsCells(t))}
      emptyText="Nothing happened in this range yet."
    >
      <div className="space-y-6">
        <ActivityChart days={activity.days} />
        <div className="grid gap-6 md:grid-cols-3">
          <div>
            <h3 className="mb-2 text-sm font-medium">Reviews by kind</h3>
            <MeterList
              label="Reviews by kind"
              rows={REVIEW_KINDS.map((k) => ({ label: REVIEW_KIND_LABELS[k], cell: t.reviews[k] }))}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Ways in</h3>
            <MeterList
              label="Reviews by way in"
              rows={[
                { label: 'Web app', cell: t.waysIn.app },
                { label: 'API key', cell: t.waysIn.api },
                { label: 'MCP', cell: t.waysIn.mcp },
                { label: 'Free review codes redeemed', cell: t.codeRedemptions },
              ]}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Quick scans</h3>
            <MeterList
              label="Quick scans"
              rows={[
                { label: 'With an account', cell: t.quickScans.signedIn },
                { label: 'Without an account', cell: t.quickScans.signedOut },
              ]}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Rewrites" cell={t.rewrites} />
          <StatTile label="Comparisons" cell={t.comparisons} />
          <StatTile label="Batches" cell={t.batches} />
          <StatTile label="Reports shared" cell={t.shares} />
          <StatTile label="Reports opened" cell={t.reportsOpened} />
          <StatTile label="PDFs downloaded" cell={t.pdfsDownloaded} />
          <StatTile label="Coaching started" cell={t.coachingStarted} />
        </div>
      </div>
    </InsightsSection>
  );
}
