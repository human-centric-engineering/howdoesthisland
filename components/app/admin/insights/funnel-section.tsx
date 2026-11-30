/**
 * Insights — the activation funnel (t-123): of the workspaces made in the
 * range, how many have reached each step by now, and how long it took.
 */
import {
  CellText,
  InsightsSection,
  MeterList,
  type MeterRow,
} from '@/components/app/admin/insights/parts';
import { formatHours } from '@/components/app/admin/insights/range';
import type { FunnelStep, InsightsFunnel } from '@/lib/app/insights/wire';

/** Each step's name as the page says it. */
export const FUNNEL_STEP_LABELS: Record<FunnelStep, string> = {
  signed_up: 'Signed up',
  first_review: 'First review',
  second_review: 'Second review',
  rewrite_or_comparison: 'Rewrite or comparison',
  shared: 'Shared a report',
};

export function FunnelSection({ funnel }: { funnel: InsightsFunnel }) {
  const signedUp = funnel.steps.find((s) => s.step === 'signed_up');
  const rows: MeterRow[] = funnel.steps.map((s) => ({
    label: FUNNEL_STEP_LABELS[s.step],
    cell: s.workspaces,
  }));

  return (
    <InsightsSection
      id="funnel"
      title="Activation funnel"
      explanation="Of the workspaces made in this range, how many have reached each step so far, and the typical time from signing up to it."
      help={
        <>
          <p>
            A review is one run on its own that ended with a report, or one comparison or batch
            however many drafts it had, so sending three drafts at once is still one review.
          </p>
          <p className="mt-2">
            Steps can come in any order: someone may compare drafts before a second review. The time
            is the median from signing up, among the workspaces that reached the step.
          </p>
        </>
      }
      empty={signedUp?.workspaces === 0}
      emptyText="No workspaces were made in this range."
    >
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <MeterList rows={rows} label="Workspaces reaching each step" />
        <table className="w-full text-sm">
          <caption className="text-muted-foreground mb-2 text-left text-xs">
            Typical time from signing up
          </caption>
          <tbody>
            {funnel.steps
              .filter((s) => s.step !== 'signed_up')
              .map((s) => (
                <tr key={s.step} className="border-b last:border-0">
                  <th scope="row" className="py-1 text-left font-normal">
                    {FUNNEL_STEP_LABELS[s.step]}
                  </th>
                  <td className="py-1 text-right tabular-nums">
                    {s.medianHoursFromSignUp === null ? (
                      <span title="Too few workspaces reached it to say">—</span>
                    ) : (
                      formatHours(s.medianHoursFromSignUp)
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground mt-3 text-xs">
        Workspaces made: <CellText cell={signedUp?.workspaces ?? 0} />
      </p>
    </InsightsSection>
  );
}
