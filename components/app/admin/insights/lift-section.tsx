/**
 * Insights — score lift (t-123): the "17 → 69", from comparisons with an
 * original (Review this draft), overall, by appeal and by framework version.
 */
import { CellText, FigureText, InsightsSection } from '@/components/app/admin/insights/parts';
import type { InsightsLift } from '@/lib/app/insights/wire';

type Lift = InsightsLift['overall'];

function LiftRow({ name, lift }: { name: string; lift: Lift }) {
  return (
    <tr className="border-b last:border-0">
      <th scope="row" className="py-1 text-left font-normal">
        {name}
      </th>
      <td className="py-1 text-right tabular-nums">
        <CellText cell={lift.comparisons} />
      </td>
      <td className="py-1 text-right tabular-nums">
        <FigureText value={lift.base} />
      </td>
      <td className="py-1 text-right tabular-nums">
        <FigureText value={lift.draft} />
      </td>
      <td className="py-1 text-right font-medium tabular-nums">
        <FigureText value={lift.lift} signed />
      </td>
      <td className="py-1 text-right tabular-nums">
        <CellText cell={lift.improved} />
      </td>
    </tr>
  );
}

/** A lift table: one row per group. Shared with the workspace drill-down (t-124). */
export function LiftTable({
  caption,
  rows,
}: {
  caption: string;
  rows: { key: string; name: string; lift: Lift }[];
}) {
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-sm font-medium">{caption}</caption>
      <thead>
        <tr className="text-muted-foreground border-b text-xs">
          <th scope="col" className="py-1 text-left font-normal">
            &nbsp;
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Comparisons
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Original
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Best draft
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Lift
          </th>
          <th scope="col" className="py-1 text-right font-normal">
            Improved
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <LiftRow key={row.key} name={row.name} lift={row.lift} />
        ))}
      </tbody>
    </table>
  );
}

const APPEAL_LABELS: Record<string, string> = {
  ethos: 'Ethos',
  pathos: 'Pathos',
  logos: 'Logos',
  kairos: 'Kairos',
};

export function LiftSection({ lift }: { lift: InsightsLift }) {
  const o = lift.overall;
  return (
    <InsightsSection
      id="lift"
      title="Score lift"
      explanation="When someone reviews a new draft against their original, how the best new draft scored against it."
      help={
        <>
          <p>
            Comes from comparisons with an original (Review this draft) made in this range, and a
            draft that got a score. Each figure is a mean out of 100; lift is the mean of draft
            minus original, and improved counts the comparisons whose best draft scored higher.
          </p>
          <p className="mt-2">
            Lift by project is in each workspace&rsquo;s drill-down: a project belongs to one
            workspace.
          </p>
        </>
      }
      empty={o.comparisons === 0}
      emptyText="No draft was reviewed against its original in this range yet."
    >
      <div className="space-y-6">
        <p className="text-3xl font-semibold tabular-nums">
          <FigureText value={o.base} /> <span aria-label="to">→</span>{' '}
          <FigureText value={o.draft} />{' '}
          <span className="text-muted-foreground text-lg">
            (<FigureText value={o.lift} signed />)
          </span>
        </p>
        <p className="text-muted-foreground -mt-4 text-xs">
          Mean score of the original, then of the best new draft, across{' '}
          <CellText cell={o.comparisons} /> comparisons; <CellText cell={o.improved} /> improved.
        </p>
        <LiftTable
          caption="By appeal"
          rows={lift.byAppeal.map((a) => ({
            key: a.appeal,
            name: APPEAL_LABELS[a.appeal] ?? a.appeal,
            lift: a,
          }))}
        />
        {lift.byVersion.length > 0 ? (
          <LiftTable
            caption="By framework version"
            rows={lift.byVersion.map((v) => ({
              key: v.frameworkVersion.id,
              name: v.frameworkVersion.label,
              lift: v,
            }))}
          />
        ) : null}
      </div>
    </InsightsSection>
  );
}
