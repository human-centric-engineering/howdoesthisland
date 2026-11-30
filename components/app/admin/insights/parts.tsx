/**
 * The pieces every Insights section is made of (t-123): the section card with
 * its plain-language explanation and empty state, a count as the API gives it
 * (`"<5"` shown as "fewer than 5", never drawn), a stat tile, and a meter list
 * (a name, a bar and a figure per row, bars on one baseline, one hue).
 *
 * Server-safe: no hooks.
 */
import type { ReactNode } from 'react';
import Link from 'next/link';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FieldHelp } from '@/components/ui/field-help';
import { HIDDEN_CELL, type Cell, type ReviewKind } from '@/lib/app/insights/wire';

/** Each kind's name, as the legend and table say it. */
export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  quick: 'Quick',
  full: 'Full',
  focused: 'Focused',
  comparison: 'In a comparison',
  batch: 'In a batch',
};

/** What a hidden count means, for its tooltip and screen readers. */
export const HIDDEN_MEANING = 'Fewer than 5, hidden so no one writer stands out';

/** A count as a number, or `null` when it is hidden. */
export const cellValue = (cell: Cell): number | null => (cell === HIDDEN_CELL ? null : cell);

/** Whether every count is nought: what a section's empty state is decided by. */
export const allNought = (cells: Cell[]): boolean => cells.every((c) => c === 0);

/** A count as text: the number, or "<5" with what it means. */
export function CellText({ cell }: { cell: Cell }) {
  if (cell === HIDDEN_CELL) {
    return (
      <abbr title={HIDDEN_MEANING} className="cursor-help no-underline">
        &lt;5
      </abbr>
    );
  }
  return <>{cell.toLocaleString('en-GB')}</>;
}

/** A score, mean or lift to one decimal place, or a dash with why when there is none. */
export function FigureText({
  value,
  signed = false,
  missing = 'Not shown: too few to go on',
}: {
  value: number | null;
  signed?: boolean;
  /** Why there is no figure, for its tooltip. */
  missing?: string;
}) {
  if (value === null) {
    return (
      <abbr title={missing} className="cursor-help no-underline">
        —
      </abbr>
    );
  }
  const text = value.toLocaleString('en-GB', { maximumFractionDigits: 1 });
  return <>{signed && value > 0 ? `+${text}` : text}</>;
}

/** A section of the page: its title, what its figures mean, and its empty state. */
export function InsightsSection({
  id,
  title,
  explanation,
  help,
  empty,
  emptyText,
  children,
}: {
  id: string;
  title: string;
  /** What the section's figures mean, in plain words: always shown. */
  explanation: ReactNode;
  /** More on how they are worked out, behind an ⓘ. */
  help?: ReactNode;
  /** Nothing to show for the range. */
  empty: boolean;
  /** What to say when there is nothing to show. */
  emptyText: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card id={id} aria-labelledby={`${id}-title`}>
      <CardHeader>
        <CardTitle
          id={`${id}-title`}
          role="heading"
          aria-level={2}
          className="flex items-center gap-1 text-lg"
        >
          {title}
          {help ? <FieldHelp title={`About ${title.toLowerCase()}`}>{help}</FieldHelp> : null}
        </CardTitle>
        <CardDescription>{explanation}</CardDescription>
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="text-muted-foreground rounded-md border border-dashed p-6 text-center text-sm">
            {emptyText}
          </p>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

/** A headline count with its name. */
export function StatTile({ label, cell, hint }: { label: string; cell: Cell; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">
        <CellText cell={cell} />
      </div>
      {hint ? <div className="text-muted-foreground text-xs">{hint}</div> : null}
    </div>
  );
}

/** One row of a {@link MeterList}. */
export interface MeterRow {
  label: string;
  cell: Cell;
  /** Where the row's figure leads, when it leads somewhere. */
  href?: string;
}

/**
 * Rows of a name, a bar and a figure, bars on one baseline and scaled to the
 * largest shown count. A hidden count draws no bar: it reads "<5".
 */
export function MeterList({ rows, label }: { rows: MeterRow[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => cellValue(r.cell) ?? 0));
  return (
    <ul aria-label={label} className="space-y-2">
      {rows.map((row) => {
        const value = cellValue(row.cell);
        const width = value === null ? 0 : (value / max) * 100;
        return (
          <li
            key={row.label}
            className="grid grid-cols-[minmax(0,3fr)_minmax(3rem,4fr)_3.5rem] items-center gap-3 text-sm"
          >
            <span className="truncate">
              {row.href ? (
                <Link href={row.href} className="underline-offset-2 hover:underline">
                  {row.label}
                </Link>
              ) : (
                row.label
              )}
            </span>
            <span className="bg-muted h-2 rounded-full" aria-hidden="true">
              <span
                className="block h-2 rounded-full bg-[#257de0] dark:bg-[#338ced]"
                style={{ width: `${width}%` }}
              />
            </span>
            <span className="text-right tabular-nums">
              <CellText cell={row.cell} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
