/**
 * Insights — one workspace (t-124): its activity, each week's reviews and
 * mean score, friction, and the score lift by project. Every count is exact:
 * nothing is hidden within one workspace (owner ruling, 2026-11-29).
 *
 * Server-safe: no hooks. Never a writer's copy, a judge's reply or a person:
 * the route carries none.
 */
import {
  CellText,
  FigureText,
  InsightsSection,
  MeterList,
  REVIEW_KIND_LABELS,
  StatTile,
  allNought,
} from '@/components/app/admin/insights/parts';
import { LiftTable } from '@/components/app/admin/insights/lift-section';
import { formatDay } from '@/components/app/admin/insights/range';
import { REVIEW_KINDS, type InsightsWorkspace } from '@/lib/app/insights/wire';

type Totals = InsightsWorkspace['totals'];

/** Reviews in the range, every kind together. */
export const reviewTotal = (t: Totals): number =>
  REVIEW_KINDS.reduce((sum, kind) => sum + t.reviews[kind], 0);

const NO_SCORE = 'No review ended with a score that week';

export function WorkspaceActivitySection({ totals: t }: { totals: Totals }) {
  const reviews = reviewTotal(t);
  return (
    <InsightsSection
      id="workspace-activity"
      title="Activity"
      explanation="What this workspace did in the range: its reviews by kind and by the way they were asked for, and what it did with them."
      help={
        <p>
          A review in a comparison or a batch counts here once per draft or item, as each is its own
          review. Comparisons and batches are also counted on their own.
        </p>
      }
      empty={allNought([
        reviews,
        t.rewrites.total,
        t.comparisons,
        t.batches,
        t.shares,
        t.counted.reportsOpened,
        t.counted.pdfsDownloaded,
        t.counted.coachingStarted,
      ])}
      emptyText="This workspace did nothing in this range."
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="Reviews" cell={reviews} />
          <StatTile label="Rewrites" cell={t.rewrites.total} />
          <StatTile label="Comparisons" cell={t.comparisons} />
          <StatTile label="Batches" cell={t.batches} />
          <StatTile label="Shares" cell={t.shares} />
          <StatTile label="Reports opened" cell={t.counted.reportsOpened} />
          <StatTile label="PDFs downloaded" cell={t.counted.pdfsDownloaded} />
          <StatTile label="Coaching started" cell={t.counted.coachingStarted} />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-medium">Reviews by kind</h3>
            <MeterList
              label="Reviews by kind"
              rows={REVIEW_KINDS.map((kind) => ({
                label: REVIEW_KIND_LABELS[kind],
                cell: t.reviews[kind],
              }))}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Reviews by way in</h3>
            <MeterList
              label="Reviews by way in"
              rows={[
                { label: 'Web app', cell: t.waysIn.app },
                { label: 'API key', cell: t.waysIn.api },
                { label: 'MCP', cell: t.waysIn.mcp },
              ]}
            />
          </div>
        </div>
      </div>
    </InsightsSection>
  );
}

export function WorkspaceWeeksSection({ weeks }: { weeks: InsightsWorkspace['weeks'] }) {
  return (
    <InsightsSection
      id="workspace-weeks"
      title="Week by week"
      explanation="Each week of the range (Monday to Sunday, UTC): what this workspace made, and the mean overall score of its reviews that ended with one."
      help={
        <p>
          The first and last weeks count only the days inside the range. The mean score is over the
          reviews that ended with a report and a score; how many is in brackets.
        </p>
      }
      empty={weeks.every((w) => allNought([w.reviews, w.rewrites, w.comparisons, w.shares]))}
      emptyText="Nothing was made in this range."
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground border-b text-xs">
            <th scope="col" className="py-1 text-left font-normal">
              Week of
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Reviews
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Rewrites
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Comparisons
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Shares
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Mean score
            </th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.week} className="border-b last:border-0">
              <th scope="row" className="py-1 text-left font-normal tabular-nums">
                {formatDay(w.week)}
              </th>
              <td className="py-1 text-right tabular-nums">
                <CellText cell={w.reviews} />
              </td>
              <td className="py-1 text-right tabular-nums">
                <CellText cell={w.rewrites} />
              </td>
              <td className="py-1 text-right tabular-nums">
                <CellText cell={w.comparisons} />
              </td>
              <td className="py-1 text-right tabular-nums">
                <CellText cell={w.shares} />
              </td>
              <td className="py-1 text-right tabular-nums">
                <FigureText value={w.meanScore} missing={NO_SCORE} />
                {w.scored > 0 ? (
                  <span className="text-muted-foreground text-xs"> ({w.scored})</span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </InsightsSection>
  );
}

export function WorkspaceFrictionSection({ totals: t }: { totals: Totals }) {
  const c = t.counted;
  const counted = [
    c.refusals.reviewCredits,
    c.refusals.reviewBudget,
    c.refusals.rewriteCredits,
    c.refusals.rewriteBudget,
    c.intakeRefused,
    c.deleted.running,
    c.deleted.soon,
    c.deleted.later,
    c.keptNowhere,
  ];
  return (
    <InsightsSection
      id="workspace-friction"
      title="Friction"
      explanation="Where things went wrong for this workspace: reviews that failed or were cancelled, requests refused, files intake couldn't read, and results thrown away."
      help={
        <p>
          Deleted soon means within ten minutes of its report being ready. Kept nowhere is a review
          run with storing turned off. To see why a review failed, ask the workspace for support
          access.
        </p>
      }
      empty={allNought([reviewTotal(t), t.rewrites.total, ...counted])}
      emptyText="Nothing failed, was refused or was thrown away in this range."
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-medium">How reviews ended</h3>
          <MeterList
            label="How reviews ended"
            rows={[
              { label: 'Completed', cell: t.ended.completed },
              { label: 'Partly completed', cell: t.ended.partial },
              { label: 'Failed', cell: t.ended.failed },
              { label: 'Cancelled', cell: t.ended.cancelled },
            ]}
          />
          <p className="text-muted-foreground mt-2 text-xs">
            {t.judgeFailures.toLocaleString('en-GB')} judge failures.{' '}
            {t.rewrites.failed.toLocaleString('en-GB')} of{' '}
            {t.rewrites.total.toLocaleString('en-GB')} rewrites failed;{' '}
            {t.rewrites.coached.toLocaleString('en-GB')} were made after coaching.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Refused, deleted or not kept</h3>
          <MeterList
            label="Refused, deleted or not kept"
            rows={[
              { label: 'Review refused: credits', cell: c.refusals.reviewCredits },
              { label: 'Review refused: budget', cell: c.refusals.reviewBudget },
              { label: 'Rewrite refused: credits', cell: c.refusals.rewriteCredits },
              { label: 'Rewrite refused: budget', cell: c.refusals.rewriteBudget },
              { label: 'File or page refused', cell: c.intakeRefused },
              { label: 'Deleted while running', cell: c.deleted.running },
              { label: 'Deleted soon after', cell: c.deleted.soon },
              { label: 'Deleted later', cell: c.deleted.later },
              { label: 'Kept nowhere', cell: c.keptNowhere },
            ]}
          />
        </div>
      </div>
    </InsightsSection>
  );
}

export function WorkspaceLiftSection({ lift }: { lift: InsightsWorkspace['lift'] }) {
  return (
    <InsightsSection
      id="workspace-lift"
      title="Score lift"
      explanation="How much this workspace's new drafts beat the original they were compared with (Review this draft), overall and by project."
      help={
        <p>
          From comparisons made in the range that had an original and a scored draft. The draft is
          the best-scoring new one. A project deleted since is named by its id.
        </p>
      }
      empty={lift.overall.comparisons === 0}
      emptyText="No comparison in this range had an original to measure against."
    >
      <div className="space-y-6">
        <LiftTable caption="Overall" rows={[{ key: 'overall', name: 'All', lift: lift.overall }]} />
        <LiftTable
          caption="By project"
          rows={lift.byProject.map(({ project, ...l }) => ({
            key: project?.id ?? 'none',
            name:
              project === null ? 'No project' : (project.name ?? `Deleted project (${project.id})`),
            lift: l,
          }))}
        />
      </div>
    </InsightsSection>
  );
}
