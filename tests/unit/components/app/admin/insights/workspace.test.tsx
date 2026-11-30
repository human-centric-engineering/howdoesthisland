// @vitest-environment happy-dom

/**
 * Tests: one workspace's Insights (t-124). The sections render a response
 * parsed with the route's schema: exact counts (a 3 reads 3, never "<5"),
 * each week's mean score or why there is none, the lift by project with a
 * deleted project and no project named, and an empty state per section. The
 * picker goes to the chosen workspace's drill-down for the page's range, once.
 *
 * @see components/app/admin/insights/workspace-sections.tsx
 * @see components/app/admin/insights/workspace-picker.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { WorkspacePicker } from '@/components/app/admin/insights/workspace-picker';
import {
  WorkspaceActivitySection,
  WorkspaceFrictionSection,
  WorkspaceLiftSection,
  WorkspaceWeeksSection,
} from '@/components/app/admin/insights/workspace-sections';
import { insightsWorkspaceSchema, type InsightsWorkspace } from '@/lib/app/insights/wire';

const RANGE = { from: '2026-11-02', to: '2026-11-15' };

const nought = {
  reviews: { quick: 0, full: 0, focused: 0, comparison: 0, batch: 0 },
  waysIn: { app: 0, api: 0, mcp: 0 },
  ended: { completed: 0, partial: 0, failed: 0, cancelled: 0 },
  judgeFailures: 0,
  rewrites: { total: 0, failed: 0, coached: 0 },
  comparisons: 0,
  batches: 0,
  shares: 0,
  counted: {
    reportsOpened: 0,
    pdfsDownloaded: 0,
    coachingStarted: 0,
    intakeRefused: 0,
    refusals: { reviewCredits: 0, reviewBudget: 0, rewriteCredits: 0, rewriteBudget: 0 },
    deleted: { running: 0, soon: 0, later: 0 },
    keptNowhere: 0,
  },
};
const noLift = { comparisons: 0, base: null, draft: null, lift: null, improved: 0 };

function response(overrides: Partial<InsightsWorkspace> = {}): InsightsWorkspace {
  return insightsWorkspaceSchema.parse({
    range: RANGE,
    workspace: { id: 'cmorg1', name: 'Acme', createdAt: '2026-10-20T09:00:00.000Z' },
    firstActivity: null,
    lastActivity: null,
    totals: nought,
    weeks: [
      {
        week: '2026-11-02',
        reviews: 0,
        rewrites: 0,
        comparisons: 0,
        shares: 0,
        scored: 0,
        meanScore: null,
      },
    ],
    lift: { overall: noLift, byProject: [] },
    ...overrides,
  });
}

/** A meter list's row as the reader sees it. */
function meterRow(list: string, label: string) {
  const row = within(screen.getByRole('list', { name: list }))
    .getByText(label)
    .closest('li');
  if (!row) throw new Error(`No row ${label} in ${list}`);
  return row;
}

describe('the sections', () => {
  it('show exact counts: 3 reads 3, not "<5"', () => {
    const data = response({
      totals: {
        ...nought,
        reviews: { ...nought.reviews, full: 3 },
        waysIn: { ...nought.waysIn, api: 3 },
      },
    });
    render(<WorkspaceActivitySection totals={data.totals} />);
    expect(meterRow('Reviews by kind', 'Full')).toHaveTextContent('3');
    expect(meterRow('Reviews by way in', 'API key')).toHaveTextContent('3');
    expect(screen.queryByText('<5')).toBeNull();
  });

  it('say so when the workspace did nothing, rather than drawing empty bars', () => {
    const data = response();
    render(
      <>
        <WorkspaceActivitySection totals={data.totals} />
        <WorkspaceWeeksSection weeks={data.weeks} />
        <WorkspaceFrictionSection totals={data.totals} />
        <WorkspaceLiftSection lift={data.lift} />
      </>
    );
    expect(screen.getByText('This workspace did nothing in this range.')).toBeInTheDocument();
    expect(screen.getByText('Nothing was made in this range.')).toBeInTheDocument();
    expect(
      screen.getByText('Nothing failed, was refused or was thrown away in this range.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('No comparison in this range had an original to measure against.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('show a workspace that only started coaching, not "did nothing"', () => {
    const data = response({
      totals: { ...nought, counted: { ...nought.counted, coachingStarted: 3 } },
    });
    render(<WorkspaceActivitySection totals={data.totals} />);
    expect(screen.queryByText('This workspace did nothing in this range.')).toBeNull();
    expect(screen.getByText('Coaching started').parentElement).toHaveTextContent('3');
  });

  it('give each week its counts and mean score, or why there is none', () => {
    const data = response({
      weeks: [
        {
          week: '2026-11-02',
          reviews: 3,
          rewrites: 2,
          comparisons: 0,
          shares: 1,
          scored: 2,
          meanScore: 50,
        },
        {
          week: '2026-11-09',
          reviews: 1,
          rewrites: 0,
          comparisons: 0,
          shares: 0,
          scored: 0,
          meanScore: null,
        },
      ],
    });
    render(<WorkspaceWeeksSection weeks={data.weeks} />);
    const first = screen.getByRole('row', { name: /2 Nov 2026/ });
    expect(
      within(first)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['3', '2', '0', '1', '50 (2)']);
    const second = screen.getByRole('row', { name: /9 Nov 2026/ });
    expect(within(second).getByTitle('No review ended with a score that week')).toBeInTheDocument();
  });

  it('name each project in the lift, a deleted one by its id, and none as no project', () => {
    const one = { comparisons: 1, base: 20, draft: 70, lift: 50, improved: 1 };
    const data = response({
      lift: {
        overall: { comparisons: 3, base: 20, draft: 70, lift: 50, improved: 3 },
        byProject: [
          { project: { id: 'cmproject1', name: 'Spring launch' }, ...one },
          { project: { id: 'cmproject2deadbeef', name: null }, ...one },
          { project: null, ...one },
        ],
      },
    });
    render(<WorkspaceLiftSection lift={data.lift} />);
    const byProject = screen.getByRole('table', { name: 'By project' });
    expect(within(byProject).getByRole('row', { name: /Spring launch/ })).toHaveTextContent('+50');
    expect(within(byProject).getByText('Deleted project (cmproject2deadbeef)')).toBeInTheDocument();
    expect(within(byProject).getByText('No project')).toBeInTheDocument();
  });

  it('give judge failures and failed and coached rewrites in friction', () => {
    const data = response({
      totals: {
        ...nought,
        reviews: { ...nought.reviews, full: 2 },
        ended: { ...nought.ended, failed: 2 },
        judgeFailures: 4,
        rewrites: { total: 3, failed: 1, coached: 2 },
        counted: { ...nought.counted, deleted: { running: 0, soon: 2, later: 0 } },
      },
    });
    render(<WorkspaceFrictionSection totals={data.totals} />);
    expect(meterRow('How reviews ended', 'Failed')).toHaveTextContent('2');
    expect(meterRow('Refused, deleted or not kept', 'Deleted soon after')).toHaveTextContent('2');
    expect(
      screen.getByText(/4 judge failures\. 1 of 3 rewrites failed; 2 were made after coaching\./)
    ).toBeInTheDocument();
  });
});

describe('WorkspacePicker', () => {
  const WORKSPACES = [
    { id: 'cmorg1', name: 'Acme', slug: 'acme' },
    { id: 'cmorg2', name: 'Zeta', slug: 'zeta' },
  ];

  beforeEach(() => {
    nav.push.mockReset();
  });

  it('goes to the chosen workspace’s drill-down for the page’s range, once', async () => {
    render(<WorkspacePicker workspaces={WORKSPACES} range={RANGE} />);
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: 'Zeta (zeta)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith(
      '/admin/insights/workspaces/cmorg2?from=2026-11-02&to=2026-11-15'
    );
  });

  it('says to choose one, and goes nowhere, when none is chosen', async () => {
    render(<WorkspacePicker workspaces={WORKSPACES} range={RANGE} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a workspace.');
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('is not shown when there is no workspace yet', () => {
    const { container } = render(<WorkspacePicker workspaces={[]} range={RANGE} />);
    expect(container).toBeEmptyDOMElement();
  });
});
