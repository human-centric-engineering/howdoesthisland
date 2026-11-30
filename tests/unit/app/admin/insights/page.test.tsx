/**
 * Tests: the Insights page (t-123). One range, from the URL, drives every
 * section: the page reads each section's route once, all at once, with that
 * range; a range the API would refuse is set aside for the default rather
 * than failing the page; and a failed read throws to the error boundary.
 *
 * @see app/admin/insights/page.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const mockRequire = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/server-load', () => ({ requireServerData: mockRequire }));

import InsightsPage from '@/app/admin/insights/page';
import { RangeForm } from '@/components/app/admin/insights/range-form';

const RANGE = { from: '2026-11-01', to: '2026-11-30' };
const figures = {
  reviews: { quick: 0, full: 0, focused: 0, comparison: 0, batch: 0 },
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
};
const lift = { comparisons: 0, base: null, draft: null, lift: null, improved: 0 };

/** Each route's answer, as the API gives it. */
const ANSWERS: Record<string, unknown> = {
  funnel: { range: RANGE, steps: [] },
  activity: { range: RANGE, days: [], totals: figures },
  lift: { range: RANGE, overall: lift, byAppeal: [], byVersion: [] },
  friction: {
    range: RANGE,
    reviews: {
      total: 0,
      completed: 0,
      partial: 0,
      failed: 0,
      cancelled: 0,
      withJudgeFailures: 0,
      judgeFailures: 0,
    },
    reviewErrors: [],
    rewrites: { total: 0, failed: 0 },
    rewriteErrors: [],
    refusals: { reviewCredits: 0, reviewBudget: 0, rewriteCredits: 0, rewriteBudget: 0 },
    intakeRefused: 0,
    deleted: { running: 0, soon: 0, later: 0 },
    keptNowhere: 0,
    coaching: { started: 0, coachedRewrites: 0 },
  },
  retention: { range: RANGE, weeks: [], cohorts: [] },
  feedback: { range: RANGE, total: 0, byKind: [], byStatus: [], bySection: [] },
};

beforeEach(() => {
  mockRequire.mockReset();
  mockRequire.mockImplementation(async (path: string) => {
    const section = /\/api\/v1\/admin\/insights\/(\w+)/.exec(path)?.[1] ?? '';
    return { data: ANSWERS[section], meta: undefined };
  });
});

const page = (params: Record<string, string>) =>
  InsightsPage({ searchParams: Promise.resolve(params) }) as Promise<ReactElement>;

/** The props the page hands its range form. */
function rangeFormProps(tree: ReactElement): { range: unknown; problem: unknown } {
  const children = (tree.props as { children: ReactElement[] }).children;
  const form = children.find((child) => child.type === RangeForm);
  if (!form) throw new Error('No range form');
  return form.props as { range: unknown; problem: unknown };
}

describe('InsightsPage', () => {
  it('reads every section once, with the URL’s range', async () => {
    const tree = await page({ from: '2026-11-01', to: '2026-11-30' });
    expect(mockRequire.mock.calls.map(([path]) => path).sort()).toEqual(
      ['activity', 'feedback', 'friction', 'funnel', 'lift', 'retention'].map(
        (s) => `/api/v1/admin/insights/${s}?from=2026-11-01&to=2026-11-30`
      )
    );
    expect(rangeFormProps(tree)).toEqual({ range: RANGE, problem: null });
  });

  it('reads them all at once, not one after another', async () => {
    let started = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    mockRequire.mockImplementation(async (path: string) => {
      started += 1;
      await gate;
      const section = /insights\/(\w+)/.exec(path)?.[1] ?? '';
      return { data: ANSWERS[section], meta: undefined };
    });
    const rendering = page({});
    await vi.waitFor(() => expect(started).toBe(6));
    release();
    await rendering;
  });

  it('sets aside a range the API would refuse, reads the default, and says why', async () => {
    const tree = await page({ from: '2024-01-01', to: '2026-11-30' });
    for (const [path] of mockRequire.mock.calls) expect(path).not.toContain('?');
    expect(rangeFormProps(tree).problem).toBe('A range is at most 366 days');
  });

  it('throws a failed read to the error boundary rather than drawing nothing', async () => {
    mockRequire.mockRejectedValueOnce(new Error('Server data load failed'));
    await expect(page({})).rejects.toThrow('Server data load failed');
  });

  it('refuses an answer that is not what the route promises', async () => {
    mockRequire.mockImplementation(async () => ({
      data: { range: RANGE, userId: 'u1' },
      meta: undefined,
    }));
    await expect(page({})).rejects.toThrow();
  });
});
