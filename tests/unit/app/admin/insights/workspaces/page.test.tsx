/**
 * Tests: one workspace's Insights page (t-124). It reads the drill-down route
 * once, with the URL's range, asking for a 404 to be the not-found page; sets
 * aside a range the API would refuse; points its range form at itself; and
 * refuses an answer that is not what the route promises. Its breadcrumb names
 * the workspace, and the bare `/admin/insights/workspaces` leads to Insights.
 *
 * @see app/admin/insights/workspaces/[orgId]/page.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const mockRequire = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/server-load', () => ({ requireServerData: mockRequire }));
const mockRedirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  })
);
vi.mock('next/navigation', () => ({ redirect: mockRedirect }));

import InsightsWorkspacesPage from '@/app/admin/insights/workspaces/page';
import InsightsWorkspacePage from '@/app/admin/insights/workspaces/[orgId]/page';
import { BreadcrumbLabel } from '@/components/admin/breadcrumb-context';
import { RangeForm } from '@/components/app/admin/insights/range-form';

const RANGE = { from: '2026-11-02', to: '2026-11-15' };
const ANSWER = {
  range: RANGE,
  workspace: { id: 'cmorg1', name: 'Acme', createdAt: '2026-10-20T09:00:00.000Z' },
  firstActivity: '2026-11-01T10:00:00.000Z',
  lastActivity: '2026-11-12T10:00:00.000Z',
  totals: {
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
  },
  weeks: [],
  lift: {
    overall: { comparisons: 0, base: null, draft: null, lift: null, improved: 0 },
    byProject: [],
  },
};

beforeEach(() => {
  mockRequire.mockReset();
  mockRequire.mockResolvedValue({ data: ANSWER, meta: undefined });
});

const page = (orgId: string, search: Record<string, string>) =>
  InsightsWorkspacePage({
    params: Promise.resolve({ orgId }),
    searchParams: Promise.resolve(search),
  }) as Promise<ReactElement>;

function rangeFormProps(tree: ReactElement) {
  const children = (tree.props as { children: ReactElement[] }).children;
  const form = children.find((child) => child.type === RangeForm);
  if (!form) throw new Error('No range form');
  return form.props as { range: unknown; problem: unknown; path: unknown };
}

/** Every string a server-rendered tree holds, in order: what the reader would see. */
function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node as { props: { children?: unknown } }).props.children);
  }
  return '';
}

describe('InsightsWorkspacePage', () => {
  it('reads the workspace once with the URL’s range, a 404 being not found', async () => {
    const tree = await page('cmorg1', { from: '2026-11-02', to: '2026-11-15' });
    expect(mockRequire).toHaveBeenCalledTimes(1);
    expect(mockRequire).toHaveBeenCalledWith(
      '/api/v1/admin/insights/workspaces/cmorg1?from=2026-11-02&to=2026-11-15',
      { notFound: true }
    );
    expect(rangeFormProps(tree)).toEqual({
      range: RANGE,
      problem: null,
      path: '/admin/insights/workspaces/cmorg1',
    });
  });

  it('names the breadcrumb’s id segment after the workspace', async () => {
    const tree = await page('cmorg1', {});
    const children = (tree.props as { children: ReactElement[] }).children;
    const label = children.find((child) => child.type === BreadcrumbLabel);
    expect(label?.props).toEqual({ segment: 'cmorg1', label: 'Acme' });
  });

  it('says when the workspace was active, or that it has made nothing yet', async () => {
    const header = async () => {
      const tree = await page('cmorg1', {});
      const children = (tree.props as { children: ReactElement[] }).children;
      return textOf(children.find((child) => child.type === 'header'));
    };
    expect(await header()).toContain('active from 1 Nov 2026 to 12 Nov 2026.');
    mockRequire.mockResolvedValue({
      data: { ...ANSWER, firstActivity: null, lastActivity: null },
      meta: undefined,
    });
    const none = await header();
    expect(none).toContain('Made on 20 Oct 2026; nothing made yet.');
    expect(none).not.toContain('active from');
  });

  it('encodes the id it was given into the path it reads', async () => {
    await page('a/b', {});
    expect(mockRequire.mock.calls[0][0]).toBe('/api/v1/admin/insights/workspaces/a%2Fb');
  });

  it('sets aside a range the API would refuse, and says why', async () => {
    const tree = await page('cmorg1', { from: '2024-01-01', to: '2026-11-30' });
    expect(mockRequire.mock.calls[0][0]).toBe('/api/v1/admin/insights/workspaces/cmorg1');
    expect(rangeFormProps(tree).problem).toBe('A range is at most 366 days');
  });

  it('refuses an answer that is not what the route promises', async () => {
    mockRequire.mockResolvedValue({ data: { ...ANSWER, userId: 'u1' }, meta: undefined });
    await expect(page('cmorg1', {})).rejects.toThrow();
  });
});

describe('InsightsWorkspacesPage', () => {
  it('sends the bare segment to Insights, where workspaces are chosen', () => {
    expect(() => InsightsWorkspacesPage()).toThrow('NEXT_REDIRECT /admin/insights');
    expect(mockRedirect).toHaveBeenCalledWith('/admin/insights');
  });
});
