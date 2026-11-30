/**
 * Insights — retention (t-123): workspaces active each week, and cohorts by
 * the week a workspace was made, shaded by the share still active.
 */
import {
  CellText,
  InsightsSection,
  allNought,
  cellValue,
} from '@/components/app/admin/insights/parts';
import { formatDay } from '@/components/app/admin/insights/range';
import type { Cell, InsightsRetention } from '@/lib/app/insights/wire';

/** One hue, lighter to darker with the share active (`dataviz` sequential blue). */
const SHADES = [
  'bg-[#cce3fd] dark:bg-[#0e3d7e]',
  'bg-[#9dc8f7] dark:bg-[#1757ac]',
  'bg-[#6aabf1] dark:bg-[#2370cd]',
  'bg-[#338ced] text-white dark:bg-[#338ced]',
  'bg-[#1b64be] text-white dark:bg-[#6aabf1] dark:text-black',
];

/** The shade for a share of a cohort, or none when either count is hidden or nought. */
function shadeOf(active: Cell, size: Cell): string {
  const a = cellValue(active);
  const s = cellValue(size);
  if (a === null || s === null || s === 0 || a === 0) return '';
  return SHADES[Math.min(SHADES.length - 1, Math.floor((a / s) * SHADES.length))];
}

/**
 * Active workspaces each week as columns, one hue, on one baseline. A hidden
 * count draws a dotted stub and reads "<5" on hover; the table has each week.
 */
function WeeklyColumns({ weeks }: { weeks: InsightsRetention['weeks'] }) {
  const max = Math.max(1, ...weeks.map((w) => cellValue(w.activeWorkspaces) ?? 0));
  return (
    <figure>
      <figcaption className="mb-2 text-sm font-medium">Active workspaces by week</figcaption>
      {weeks.some((w) => (cellValue(w.activeWorkspaces) ?? 0) > 0) ? (
        <>
          <div className="flex h-32 items-end gap-0.5 border-b" aria-hidden="true">
            {weeks.map((w) => {
              const value = cellValue(w.activeWorkspaces);
              return (
                <div
                  key={w.week}
                  title={`Week of ${formatDay(w.week)}: ${value === null ? 'fewer than 5' : value}`}
                  className="flex h-full flex-1 items-end"
                >
                  {value === null ? (
                    <span className="block h-2 w-full rounded-t-sm border border-b-0 border-dashed border-[#257de0] dark:border-[#338ced]" />
                  ) : (
                    <span
                      className="block w-full rounded-t-sm bg-[#257de0] dark:bg-[#338ced]"
                      style={{ height: `${(value / max) * 100}%` }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-muted-foreground mt-1 flex justify-between text-xs">
            <span>{formatDay(weeks[0]?.week ?? '')}</span>
            <span>{formatDay(weeks.at(-1)?.week ?? '')}</span>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground rounded-md border border-dashed p-6 text-center text-sm">
          No week had 5 or more active workspaces, so there is nothing to draw. The table has each
          week.
        </p>
      )}
      <details className="mt-2 text-sm">
        <summary className="text-muted-foreground cursor-pointer text-xs">Show as a table</summary>
        <table className="mt-2 w-full text-xs">
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week} className="border-b last:border-0">
                <th scope="row" className="py-1 text-left font-normal">
                  Week of {formatDay(w.week)}
                </th>
                <td className="py-1 text-right tabular-nums">
                  <CellText cell={w.activeWorkspaces} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export function RetentionSection({ retention }: { retention: InsightsRetention }) {
  const { weeks, cohorts } = retention;
  // Weeks that made no workspace have no cohort to follow.
  const made = cohorts.filter((c) => c.size !== 0);
  const longest = Math.max(0, ...made.map((c) => c.active.length));
  return (
    <InsightsSection
      id="retention"
      title="Retention"
      explanation="How many workspaces were active each week, and of the workspaces made each week, how many came back in the weeks after."
      help={
        <>
          <p>
            A workspace is active in a week when anything was reviewed, rewritten, compared, batched
            or shared in it. Weeks run Monday to Sunday (UTC), and cover every week the range
            touches, so the first and last may reach past it.
          </p>
          <p className="mt-2">
            Workspaces, not people: a personal workspace is one writer, and the figures keep no
            record of who did what.
          </p>
        </>
      }
      empty={allNought([...weeks.map((w) => w.activeWorkspaces), ...cohorts.map((c) => c.size)])}
      emptyText="No workspace was made or active in this range yet."
    >
      <div className="space-y-6">
        <WeeklyColumns weeks={weeks} />
        {made.length === 0 ? (
          <p className="text-muted-foreground text-sm">No workspace was made in this range.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <caption className="mb-2 text-left text-sm font-medium">
                Cohorts: of the workspaces made each week, how many were active
              </caption>
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th scope="col" className="py-1 pr-2 text-left font-normal">
                    Made the week of
                  </th>
                  <th scope="col" className="px-2 py-1 text-right font-normal">
                    Made
                  </th>
                  {Array.from({ length: longest }, (_, i) => (
                    <th key={i} scope="col" className="px-2 py-1 text-right font-normal">
                      {i === 0 ? 'Same week' : `+${i} wk`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {made.map((c) => (
                  <tr key={c.week} className="border-b last:border-0">
                    <th scope="row" className="py-1 pr-2 text-left font-normal whitespace-nowrap">
                      {formatDay(c.week)}
                    </th>
                    <td className="px-2 py-1 text-right tabular-nums">
                      <CellText cell={c.size} />
                    </td>
                    {Array.from({ length: longest }, (_, i) => {
                      const active = c.active[i];
                      return (
                        <td
                          key={i}
                          className={`px-2 py-1 text-right tabular-nums ${active === undefined ? '' : shadeOf(active, c.size)}`}
                        >
                          {active === undefined ? '' : <CellText cell={active} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </InsightsSection>
  );
}
