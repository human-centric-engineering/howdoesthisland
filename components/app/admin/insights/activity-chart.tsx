'use client';

/**
 * Reviews per day by kind (t-123): stacked columns, one categorical hue per
 * kind in fixed order (validated light and dark, `dataviz` palette), a legend,
 * a hover tooltip, and a table view beside it.
 *
 * A hidden count ("<5") is not drawn: it has no height to give. The tooltip
 * and the table say "<5" for it, and the note under the chart says so.
 */
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from 'recharts';

import { CellText, REVIEW_KIND_LABELS, cellValue } from '@/components/app/admin/insights/parts';
import { formatDay, formatShortDay } from '@/components/app/admin/insights/range';
import { REVIEW_KINDS, type InsightsActivity, type ReviewKind } from '@/lib/app/insights/wire';

/** Fixed order: slot n is always the same kind. Light, then dark (`dataviz` reference palette). */
const KIND_COLOURS: Record<ReviewKind, string> = {
  quick: 'var(--insights-kind-1)',
  full: 'var(--insights-kind-2)',
  focused: 'var(--insights-kind-3)',
  comparison: 'var(--insights-kind-4)',
  batch: 'var(--insights-kind-5)',
};

const PALETTE_VARS =
  '[--insights-kind-1:#257de0] [--insights-kind-2:#f47230] [--insights-kind-3:#00b894] [--insights-kind-4:#f2a600] [--insights-kind-5:#ee7fac] ' +
  'dark:[--insights-kind-1:#338ced] dark:[--insights-kind-2:#e76624] dark:[--insights-kind-3:#00a888] dark:[--insights-kind-4:#d28e05] dark:[--insights-kind-5:#e24d8b]';

type Day = InsightsActivity['days'][number];

export function KindTooltip({
  active,
  payload,
  label,
}: TooltipContentProps<TooltipValueType, string | number>) {
  if (!active || !payload?.length) return null;
  const day = (payload[0]?.payload as { source?: Day } | undefined)?.source;
  if (!day) return null;
  return (
    <div className="bg-popover text-popover-foreground rounded-md border p-2 text-xs shadow-sm">
      <div className="mb-1 font-medium">{formatDay(String(label))}</div>
      {REVIEW_KINDS.map((kind) => (
        <div key={kind} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block size-2 rounded-sm"
              style={{ background: KIND_COLOURS[kind] }}
            />
            {REVIEW_KIND_LABELS[kind]}
          </span>
          <span className="tabular-nums">
            <CellText cell={day.reviews[kind]} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function ActivityChart({ days }: { days: Day[] }) {
  const data = days.map((day) => ({
    day: day.day,
    source: day,
    ...Object.fromEntries(REVIEW_KINDS.map((k) => [k, cellValue(day.reviews[k])])),
  }));
  const hidden = days.some((d) => REVIEW_KINDS.some((k) => cellValue(d.reviews[k]) === null));
  const drawable = days.some((d) => REVIEW_KINDS.some((k) => (cellValue(d.reviews[k]) ?? 0) > 0));

  return (
    <figure className={PALETTE_VARS}>
      {drawable ? (
        <div
          className="h-64"
          role="img"
          aria-label="Reviews per day by kind; the table below gives each day's figures"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="day"
                tickFormatter={formatShortDay}
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                allowDecimals={false}
                width={32}
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip content={KindTooltip} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
              {REVIEW_KINDS.map((kind, i) => (
                <Bar
                  key={kind}
                  dataKey={kind}
                  stackId="reviews"
                  fill={KIND_COLOURS[kind]}
                  stroke="var(--card)"
                  strokeWidth={1}
                  radius={i === REVIEW_KINDS.length - 1 ? [4, 4, 0, 0] : 0}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted-foreground rounded-md border border-dashed p-6 text-center text-sm">
          No kind reached 5 reviews on any one day, so there is nothing to draw. The table has each
          day, and the totals below cover the whole range.
        </p>
      )}
      {drawable ? (
        <ul
          aria-label="Kinds of review"
          className="mt-2 flex flex-wrap justify-center gap-3 text-xs"
        >
          {REVIEW_KINDS.map((kind) => (
            <li key={kind} className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-sm"
                style={{ background: KIND_COLOURS[kind] }}
              />
              {REVIEW_KIND_LABELS[kind]}
            </li>
          ))}
        </ul>
      ) : null}
      {hidden && drawable ? (
        <figcaption className="text-muted-foreground mt-1 text-xs">
          A kind with fewer than 5 on a day is not drawn; the table shows it as &lt;5.
        </figcaption>
      ) : null}
      <details className="mt-2 text-sm">
        <summary className="text-muted-foreground cursor-pointer text-xs">Show as a table</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-1 text-left font-medium">
                  Day
                </th>
                {REVIEW_KINDS.map((kind) => (
                  <th key={kind} scope="col" className="py-1 text-right font-medium">
                    {REVIEW_KIND_LABELS[kind]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.day} className="border-b last:border-0">
                  <th scope="row" className="py-1 text-left font-normal">
                    {formatDay(day.day)}
                  </th>
                  {REVIEW_KINDS.map((kind) => (
                    <td key={kind} className="py-1 text-right tabular-nums">
                      <CellText cell={day.reviews[kind]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
