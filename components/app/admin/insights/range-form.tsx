'use client';

/**
 * The Insights page's one date range (t-123). Choosing a range writes it to
 * the URL, and the page re-reads every section for it at once: one navigation,
 * never a request per section from here.
 */
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { FieldHelp } from '@/components/ui/field-help';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RANGE_PRESETS,
  presetRange,
  rangeQuery,
  spanDays,
} from '@/components/app/admin/insights/range';
import {
  ADMIN_INSIGHTS_PATH,
  MAX_RANGE_DAYS,
  adminInsightsWorkspacePath,
  type InsightsRange,
} from '@/lib/app/insights/wire';

export function RangeForm({
  range,
  problem,
  workspaceId,
}: {
  range: InsightsRange;
  problem: string | null;
  /** On one workspace's drill-down (t-124), its id: the range is for that page. */
  workspaceId?: string;
}) {
  const path = workspaceId ? adminInsightsWorkspacePath(workspaceId) : ADMIN_INSIGHTS_PATH;
  const router = useRouter();
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [error, setError] = useState<string | null>(null);

  const go = (next: InsightsRange) => {
    if (!next.from || !next.to) return setError('Choose a first and a last day.');
    if (next.from > next.to) return setError('The last day comes on or after the first.');
    if (spanDays(next.from, next.to) > MAX_RANGE_DAYS) {
      return setError(`A range is at most ${MAX_RANGE_DAYS} days.`);
    }
    setError(null);
    router.push(`${path}${rangeQuery(next)}`);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    go({ from, to });
  };

  return (
    // Its own checks below hold every limit the inputs declare (a real day,
    // the last on or after the first, at most 366 days), so a refused range
    // says why in one place rather than in the browser's bubble.
    <form
      method="post"
      noValidate
      onSubmit={submit}
      className="flex flex-wrap items-end gap-3"
      aria-label="Date range"
    >
      <div className="space-y-1">
        <Label htmlFor="insights-from" className="flex items-center gap-1">
          From
          <FieldHelp title="The date range">
            <p>
              Every figure on the page is for this range: days in UTC, both ends included, up to{' '}
              {MAX_RANGE_DAYS} days.
              {workspaceId ? null : ' The funnel follows the workspaces made in it to today.'}
            </p>
            <p className="mt-2">
              {workspaceId
                ? 'Counts here are exact: only figures across workspaces hide 1 to 4.'
                : 'Counts of 1 to 4 show as <5, so no one writer stands out.'}
            </p>
          </FieldHelp>
        </Label>
        <Input
          id="insights-from"
          type="date"
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
          required
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="insights-to">To</Label>
        <Input
          id="insights-to"
          type="date"
          value={to}
          min={from}
          onChange={(e) => setTo(e.target.value)}
          required
        />
      </div>
      <Button type="submit">Show</Button>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Quick ranges">
        {RANGE_PRESETS.map((days) => (
          <Button
            key={days}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const next = presetRange(days);
              setFrom(next.from);
              setTo(next.to);
              go(next);
            }}
          >
            Last {days} days
          </Button>
        ))}
      </div>
      {error || problem ? (
        <p role="alert" className="text-destructive w-full text-sm">
          {error ?? `${problem}. Showing the last 30 days instead.`}
        </p>
      ) : null}
    </form>
  );
}
