// @vitest-environment happy-dom

/**
 * Tests: the Insights sections (t-123), each rendered from a response shaped
 * as its route answers it (parsed with the route's own schema), and each with
 * its empty state rather than empty axes. A hidden count reads "<5" and is
 * never drawn; the page shows no person and no copy because the responses
 * carry none.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { KindTooltip } from '@/components/app/admin/insights/activity-chart';
import { ActivitySection } from '@/components/app/admin/insights/activity-section';
import { FeedbackSection } from '@/components/app/admin/insights/feedback-section';
import { FrictionSection } from '@/components/app/admin/insights/friction-section';
import { FunnelSection } from '@/components/app/admin/insights/funnel-section';
import { LiftSection } from '@/components/app/admin/insights/lift-section';
import { RetentionSection } from '@/components/app/admin/insights/retention-section';
import {
  insightsActivitySchema,
  insightsFeedbackSchema,
  insightsFrictionSchema,
  insightsFunnelSchema,
  insightsLiftSchema,
  insightsRetentionSchema,
  type Cell,
} from '@/lib/app/insights/wire';

const RANGE = { from: '2026-11-29', to: '2026-11-30' };

/** A meter list's row as the reader sees it: its name and figure. */
function meterRow(list: string, label: string) {
  const row = within(screen.getByRole('list', { name: list }))
    .getByText(label)
    .closest('li');
  if (!row) throw new Error(`No row ${label} in ${list}`);
  return row;
}

// ─── Funnel ──────────────────────────────────────────────────────────────────

const funnel = (signedUp: Cell, first: Cell, hours: number | null) =>
  insightsFunnelSchema.parse({
    range: RANGE,
    steps: [
      { step: 'signed_up', workspaces: signedUp, medianHoursFromSignUp: null },
      { step: 'first_review', workspaces: first, medianHoursFromSignUp: hours },
      { step: 'second_review', workspaces: '<5', medianHoursFromSignUp: null },
      { step: 'rewrite_or_comparison', workspaces: 0, medianHoursFromSignUp: null },
      { step: 'shared', workspaces: 0, medianHoursFromSignUp: null },
    ],
  });

describe('FunnelSection', () => {
  it('shows each step’s workspaces and the typical time to it', () => {
    render(<FunnelSection funnel={funnel(12, 6, 3.5)} />);
    expect(meterRow('Workspaces reaching each step', 'Signed up')).toHaveTextContent('12');
    expect(meterRow('Workspaces reaching each step', 'First review')).toHaveTextContent('6');
    expect(meterRow('Workspaces reaching each step', 'Second review')).toHaveTextContent('<5');
    expect(screen.getByRole('row', { name: /First review/ })).toHaveTextContent('3.5 h');
    // No median for a hidden count: a dash that says why.
    expect(
      within(screen.getByRole('row', { name: /Second review/ })).getByTitle(/Too few/)
    ).toBeInTheDocument();
  });

  it('reads a response with no steps as no workspaces made', () => {
    render(<FunnelSection funnel={insightsFunnelSchema.parse({ range: RANGE, steps: [] })} />);
    expect(screen.getByText('No workspaces were made in this range.')).toBeInTheDocument();
  });

  it('says so when no workspace was made', () => {
    render(<FunnelSection funnel={funnel(0, 0, null)} />);
    expect(screen.getByText('No workspaces were made in this range.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

// ─── Activity ────────────────────────────────────────────────────────────────

const figures = (reviews: Record<string, Cell>, extra: Partial<Record<string, Cell>> = {}) => ({
  reviews: { quick: 0, full: 0, focused: 0, comparison: 0, batch: 0, ...reviews },
  waysIn: { app: 0, api: 0, mcp: 0 },
  codeRedemptions: 0,
  rewrites: 0,
  comparisons: 0,
  batches: 0,
  shares: 0,
  coachingStarted: 0,
  quickScans: { signedIn: 0, signedOut: 0 },
  reportsOpened: 0,
  pdfsDownloaded: 0,
  ...extra,
});

describe('ActivitySection', () => {
  it('shows the totals, each day in the table, and hides 1 to 4', () => {
    const activity = insightsActivitySchema.parse({
      range: RANGE,
      days: [
        { day: '2026-11-29', ...figures({ full: 6, quick: '<5' }) },
        { day: '2026-11-30', ...figures({ full: 0 }) },
      ],
      totals: {
        ...figures({ full: 6, quick: '<5' }, { rewrites: 7, reportsOpened: '<5' }),
        waysIn: { app: 9, api: '<5', mcp: 0 },
      },
    });
    render(<ActivitySection activity={activity} />);

    expect(meterRow('Reviews by kind', 'Full')).toHaveTextContent('6');
    expect(meterRow('Reviews by kind', 'Quick')).toHaveTextContent('<5');
    expect(meterRow('Reviews by way in', 'Web app')).toHaveTextContent('9');
    expect(meterRow('Reviews by way in', 'API key')).toHaveTextContent('<5');
    expect(screen.getByText('Rewrites').parentElement).toHaveTextContent('7');
    // A hidden count explains itself.
    expect(screen.getAllByTitle(/Fewer than 5/).length).toBeGreaterThan(0);
    // The table view has each day, the legend each kind in order.
    expect(screen.getByRole('row', { name: /29 Nov 2026/ })).toHaveTextContent('6');
    expect(
      within(screen.getByRole('list', { name: 'Kinds of review' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['Quick', 'Full', 'Focused', 'In a comparison', 'In a batch']);
    expect(screen.getByText(/A kind with fewer than 5 on a day is not drawn/)).toBeInTheDocument();
  });

  it('adds no note about hidden kinds when nothing is hidden', () => {
    const activity = insightsActivitySchema.parse({
      range: RANGE,
      days: [{ day: '2026-11-29', ...figures({ full: 6 }) }],
      totals: figures({ full: 6 }),
    });
    render(<ActivitySection activity={activity} />);
    expect(screen.queryByText(/A kind with fewer than 5 on a day/)).not.toBeInTheDocument();
  });

  it('gives each kind’s count for the day hovered, "<5" for a hidden one', () => {
    const day = { day: '2026-11-29', ...figures({ full: 6, quick: '<5' }) };
    const props = (over: object) =>
      ({
        active: true,
        label: '2026-11-29',
        payload: [{ payload: { source: day } }],
        ...over,
      }) as unknown as Parameters<typeof KindTooltip>[0];
    const { container, rerender } = render(<KindTooltip {...props({})} />);
    expect(container).toHaveTextContent('29 Nov 2026');
    expect(container).toHaveTextContent('Full6');
    expect(container).toHaveTextContent('Quick<5');
    rerender(<KindTooltip {...props({ active: false })} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<KindTooltip {...props({ payload: [{ payload: {} }] })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says there is nothing to draw when no day has 5 of a kind, and keeps the totals', () => {
    const activity = insightsActivitySchema.parse({
      range: RANGE,
      days: [{ day: '2026-11-29', ...figures({ full: '<5' }) }],
      totals: figures({ full: '<5' }),
    });
    render(<ActivitySection activity={activity} />);
    expect(screen.getByText(/No kind reached 5 reviews on any one day/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(meterRow('Reviews by kind', 'Full')).toHaveTextContent('<5');
  });

  it('says so when nothing happened', () => {
    const activity = insightsActivitySchema.parse({
      range: RANGE,
      days: [{ day: '2026-11-29', ...figures({}) }],
      totals: figures({}),
    });
    render(<ActivitySection activity={activity} />);
    expect(screen.getByText('Nothing happened in this range yet.')).toBeInTheDocument();
  });
});

// ─── Lift ────────────────────────────────────────────────────────────────────

const lift = (comparisons: Cell) => {
  const shown = comparisons !== 0;
  const fig = {
    comparisons,
    base: shown ? 18.8 : null,
    draft: shown ? 42.5 : null,
    lift: shown ? 23.8 : null,
    improved: shown ? 6 : 0,
  };
  return insightsLiftSchema.parse({
    range: RANGE,
    overall: fig,
    byAppeal: ['ethos', 'pathos', 'logos', 'kairos'].map((appeal) => ({ appeal, ...fig })),
    byVersion: shown
      ? [
          {
            frameworkVersion: { id: 'v1', label: 'Persuasion 0.6.0' },
            comparisons: '<5',
            base: null,
            draft: null,
            lift: null,
            improved: '<5',
          },
        ]
      : [],
  });
};

describe('LiftSection', () => {
  it('shows the original against the best draft, by appeal and by version', () => {
    render(<LiftSection lift={lift(8)} />);
    // The headline: the original's mean, then the best draft's, and the lift.
    const headline = screen.getByText('(', { exact: false, selector: 'span' }).closest('p');
    expect(headline).toHaveTextContent('18.8 → 42.5 (+23.8)');
    expect(screen.getByRole('row', { name: /Kairos/ })).toHaveTextContent('818.842.5+23.86');
    const version = screen.getByRole('row', { name: /Persuasion 0.6.0/ });
    expect(version).toHaveTextContent('<5');
    expect(within(version).getAllByTitle('Not shown: too few to go on')).toHaveLength(3);
  });

  it('leaves out the version table when no version has a comparison, and names an appeal it doesn’t know by its key', () => {
    const shown = lift(8);
    render(
      <LiftSection
        lift={{ ...shown, byVersion: [], byAppeal: [{ ...shown.overall, appeal: 'eunoia' }] }}
      />
    );
    expect(screen.queryByText('By framework version')).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /eunoia/ })).toBeInTheDocument();
  });

  it('says so when no draft was reviewed against its original', () => {
    render(<LiftSection lift={lift(0)} />);
    expect(
      screen.getByText('No draft was reviewed against its original in this range yet.')
    ).toBeInTheDocument();
  });
});

// ─── Friction ────────────────────────────────────────────────────────────────

const friction = (failed: Cell) =>
  insightsFrictionSchema.parse({
    range: RANGE,
    reviews: {
      total: failed === 0 ? 0 : 20,
      completed: failed === 0 ? 0 : 8,
      partial: 0,
      failed,
      cancelled: 0,
      withJudgeFailures: 0,
      judgeFailures: 0,
    },
    reviewErrors: failed === 0 ? [] : [{ code: 'ALL_JUDGES_FAILED', count: 12 }],
    rewrites: { total: 0, failed: 0 },
    rewriteErrors: [],
    refusals: { reviewCredits: '<5', reviewBudget: 0, rewriteCredits: 0, rewriteBudget: 0 },
    intakeRefused: 5,
    deleted: { running: 0, soon: '<5', later: 0 },
    keptNowhere: 0,
    coaching: { started: 0, coachedRewrites: 0 },
  });

describe('FrictionSection', () => {
  it('shows how reviews ended, failures by code, and what was refused or thrown away', () => {
    render(<FrictionSection friction={friction(12)} />);
    expect(meterRow('How reviews ended', 'Failed')).toHaveTextContent('12');
    expect(screen.getByRole('row', { name: /ALL_JUDGES_FAILED/ })).toHaveTextContent('12');
    expect(meterRow('Refused, deleted or not kept', 'File or page refused')).toHaveTextContent('5');
    expect(meterRow('Refused, deleted or not kept', 'Review refused: credits')).toHaveTextContent(
      '<5'
    );
  });

  it('says so when nothing went wrong', () => {
    const quiet = insightsFrictionSchema.parse({
      ...friction(0),
      refusals: { reviewCredits: 0, reviewBudget: 0, rewriteCredits: 0, rewriteBudget: 0 },
      intakeRefused: 0,
      deleted: { running: 0, soon: 0, later: 0 },
    });
    render(<FrictionSection friction={quiet} />);
    expect(
      screen.getByText('Nothing failed, was refused or was thrown away in this range.')
    ).toBeInTheDocument();
  });
});

// ─── Retention ───────────────────────────────────────────────────────────────

describe('RetentionSection', () => {
  const retention = insightsRetentionSchema.parse({
    range: RANGE,
    weeks: [
      { week: '2026-11-16', activeWorkspaces: 6 },
      { week: '2026-11-23', activeWorkspaces: '<5' },
    ],
    cohorts: [
      { week: '2026-11-16', size: 6, active: [6, 5] },
      { week: '2026-11-23', size: 0, active: [0] },
    ],
  });

  it('shows weekly activity and each cohort that made workspaces, shaded by the share active', () => {
    render(<RetentionSection retention={retention} />);
    expect(screen.getByTitle('Week of 16 Nov 2026: 6')).toBeInTheDocument();
    expect(screen.getByTitle('Week of 23 Nov 2026: fewer than 5')).toBeInTheDocument();
    const cohort = screen.getByRole('row', { name: /^16 Nov 2026/ });
    expect(cohort).toHaveTextContent('665');
    // A week that made no workspace has no cohort row.
    expect(screen.queryByRole('row', { name: /^23 Nov 2026 0/ })).not.toBeInTheDocument();
  });

  it('draws no weekly chart when every week is hidden, and says why', () => {
    render(
      <RetentionSection
        retention={insightsRetentionSchema.parse({
          range: RANGE,
          weeks: [{ week: '2026-11-23', activeWorkspaces: '<5' }],
          cohorts: [{ week: '2026-11-23', size: '<5', active: ['<5'] }],
        })}
      />
    );
    expect(screen.getByText(/No week had 5 or more active workspaces/)).toBeInTheDocument();
    expect(screen.queryByTitle(/Week of 23 Nov 2026/)).not.toBeInTheDocument();
  });

  it('says so when no workspace was made or active', () => {
    render(
      <RetentionSection
        retention={insightsRetentionSchema.parse({
          range: RANGE,
          weeks: [{ week: '2026-11-23', activeWorkspaces: 0 }],
          cohorts: [{ week: '2026-11-23', size: 0, active: [0] }],
        })}
      />
    );
    expect(
      screen.getByText('No workspace was made or active in this range yet.')
    ).toBeInTheDocument();
  });
});

// ─── Feedback ────────────────────────────────────────────────────────────────

describe('FeedbackSection', () => {
  const keys = (list: string[], counts: Record<string, Cell>) =>
    list.map((key) => ({ key, count: counts[key] ?? 0 }));

  it('counts reports by kind, status and section, each opening the inbox for the range', () => {
    const feedback = insightsFeedbackSchema.parse({
      range: RANGE,
      total: 7,
      byKind: keys(['review', 'rewrite', 'request', 'bug', 'praise', 'other', 'novel'], {
        review: 5,
        bug: '<5',
        novel: 5,
      }),
      byStatus: keys(['new', 'triaged', 'actioned', 'wont_do', 'parked'], { new: 7, parked: 5 }),
      bySection: keys(['verdict', 'lands', 'none', 'other'], { verdict: 5, none: '<5', other: 5 }),
    });
    render(<FeedbackSection feedback={feedback} />);
    expect(meterRow('Feedback by kind', 'About a review')).toHaveTextContent('5');
    // A kind or status the page has no name for yet is shown by its key.
    expect(meterRow('Feedback by kind', 'novel')).toHaveTextContent('5');
    expect(screen.getByRole('link', { name: 'About a review' })).toHaveAttribute(
      'href',
      '/admin/feedback?kind=review&from=2026-11-29&to=2026-11-30'
    );
    expect(screen.getByRole('link', { name: 'New' })).toHaveAttribute(
      'href',
      '/admin/feedback?status=new&from=2026-11-29&to=2026-11-30'
    );
    expect(screen.getByRole('link', { name: 'Verdict' })).toHaveAttribute(
      'href',
      '/admin/feedback?section=verdict&from=2026-11-29&to=2026-11-30'
    );
    // No section to filter by: named, not linked. A section with none is left out.
    expect(meterRow('Feedback by report section', 'No section')).toHaveTextContent('<5');
    expect(screen.queryByRole('link', { name: 'No section' })).not.toBeInTheDocument();
    expect(screen.queryByText('Lands')).not.toBeInTheDocument();
    expect(meterRow('Feedback by report section', 'A section no longer shown')).toHaveTextContent(
      '5'
    );
  });

  it('says so when no feedback was sent, and still leads to the inbox', () => {
    const feedback = insightsFeedbackSchema.parse({
      range: RANGE,
      total: 0,
      byKind: keys(['review'], {}),
      byStatus: keys(['new'], {}),
      bySection: keys(['none'], {}),
    });
    render(<FeedbackSection feedback={feedback} />);
    expect(screen.getByText(/No feedback was sent in this range/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the inbox' })).toHaveAttribute(
      'href',
      '/admin/feedback?from=2026-11-29&to=2026-11-30'
    );
  });
});
