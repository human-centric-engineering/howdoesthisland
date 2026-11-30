/**
 * Tests: the Insights figures (t-122), each against a hand-written population.
 *
 * Every count is hidden as "<5" when it is 1 to 4 and shown from 5; nought is
 * shown. A mean or median over a hidden count is null.
 *
 * @see lib/app/insights/figures.ts
 */
import { describe, expect, it } from 'vitest';
import {
  activityFigures,
  cell,
  daysOf,
  feedbackFigures,
  frictionFigures,
  funnelFigures,
  liftFigures,
  meanOf,
  medianOf,
  retentionFigures,
  reviewKind,
  weekStart,
  weeksOf,
  workspaceFigures,
  type ActivityReview,
  type CountRow,
  type FunnelFact,
  type LiftFact,
  type WorkspaceFact,
} from '@/lib/app/insights/figures';
import {
  insightsActivitySchema,
  insightsLiftSchema,
  insightsWorkspaceSchema,
} from '@/lib/app/insights/wire';

const at = (iso: string) => new Date(iso);
const times = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));

describe('small cells', () => {
  it('hides 1 to 4, shows nought and 5 up', () => {
    expect([0, 1, 4, 5, 6].map(cell)).toEqual([0, '<5', '<5', 5, 6]);
  });

  it('gives no mean or median over 4 values, and one over 5', () => {
    expect(meanOf([1, 2, 3, 4])).toBeNull();
    expect(medianOf([1, 2, 3, 4])).toBeNull();
    expect(meanOf([1, 2, 3, 4, 5])).toBe(3);
    expect(medianOf([5, 1, 4, 2, 3])).toBe(3);
    expect(medianOf([1, 2, 3, 4, 5, 6])).toBe(3.5);
    expect(meanOf([])).toBeNull();
  });

  it('rounds a mean to one decimal place', () => {
    expect(meanOf([1, 1, 1, 1, 2, 2])).toBe(1.3);
  });
});

describe('days and weeks', () => {
  it('lists every day of the range, both ends included', () => {
    expect(daysOf({ from: '2026-11-28', to: '2026-12-01' })).toEqual([
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
  });

  it('starts a week on the UTC Monday, Sunday included in the week before', () => {
    // 2026-11-30 is a Monday.
    expect(weekStart(at('2026-11-30T00:00:00.000Z'))).toEqual(at('2026-11-30T00:00:00.000Z'));
    expect(weekStart(at('2026-12-06T23:59:59.999Z'))).toEqual(at('2026-11-30T00:00:00.000Z'));
    expect(weekStart(at('2026-11-29T23:59:59.999Z'))).toEqual(at('2026-11-23T00:00:00.000Z'));
  });

  it('lists every week the range touches', () => {
    expect(weeksOf({ from: '2026-11-29', to: '2026-12-07' }).map((w) => w.toISOString())).toEqual([
      '2026-11-23T00:00:00.000Z',
      '2026-11-30T00:00:00.000Z',
      '2026-12-07T00:00:00.000Z',
    ]);
  });
});

describe('reviewKind', () => {
  it.each([
    [{ profile: 'quick', setKind: null }, 'quick'],
    [{ profile: 'full', setKind: null }, 'full'],
    [{ profile: 'core', setKind: null }, 'focused'],
    [{ profile: 'custom', setKind: null }, 'focused'],
    [{ profile: 'quick', setKind: 'COMPARISON' }, 'comparison'],
    [{ profile: 'full', setKind: 'BATCH' }, 'batch'],
  ] as const)('%o is %s', (review, kind) => {
    expect(reviewKind(review)).toBe(kind);
  });
});

describe('activityFigures', () => {
  const RANGE = { from: '2026-11-29', to: '2026-11-30' };
  const review = (iso: string, over: Partial<ActivityReview> = {}): ActivityReview => ({
    occurredAt: at(iso),
    profile: 'full',
    setKind: null,
    via: 'APP',
    ...over,
  });

  const population = {
    reviews: [
      // 29th: six full reviews in the app, four quick by API key, one in a batch by MCP.
      ...times(6, () => review('2026-11-29T09:00:00.000Z')),
      ...times(4, () => review('2026-11-29T10:00:00.000Z', { profile: 'quick', via: 'API' })),
      review('2026-11-29T11:00:00.000Z', { setKind: 'BATCH', via: 'MCP' }),
      // 30th: five comparison reviews in the app.
      ...times(5, () => review('2026-11-30T12:00:00.000Z', { setKind: 'COMPARISON' })),
      // Outside the range.
      ...times(5, () => review('2026-12-01T00:00:00.000Z')),
      ...times(5, () => review('2026-11-28T23:59:59.999Z')),
    ],
    facts: [
      ...times(5, () => ({ kind: 'REWRITE' as const, occurredAt: at('2026-11-29T12:00:00.000Z') })),
      { kind: 'COMPARISON' as const, occurredAt: at('2026-11-30T12:00:00.000Z') },
      { kind: 'SHARE' as const, occurredAt: at('2026-11-30T13:00:00.000Z') },
    ],
    counts: [
      { day: at('2026-11-29T00:00:00.000Z'), metric: 'QUICK_SCAN_SIGNED_OUT', count: 7 },
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'QUICK_SCAN_SIGNED_OUT', count: 3 },
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'QUICK_SCAN_SIGNED_IN', count: 5 },
      // Two workspaces' rows on one day add up.
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'REPORT_OPENED', count: 3 },
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'REPORT_OPENED', count: 2 },
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'REPORT_PDF_DOWNLOADED', count: 1 },
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'COACHING_STARTED', count: 6 },
      // A metric activity doesn't show.
      { day: at('2026-11-30T00:00:00.000Z'), metric: 'INTAKE_REFUSED', count: 9 },
    ] satisfies CountRow[],
    redemptions: times(5, () => ({ createdAt: at('2026-11-30T08:00:00.000Z') })),
  };

  const result = activityFigures(RANGE, population);

  it('answers what the schema says', () => {
    expect(insightsActivitySchema.parse(result)).toEqual(result);
  });

  it('counts each day by kind and way in, hiding 1 to 4', () => {
    expect(result.days.map((d) => d.day)).toEqual(['2026-11-29', '2026-11-30']);
    const [first, second] = result.days;
    expect(first.reviews).toEqual({ quick: '<5', full: 6, focused: 0, comparison: 0, batch: '<5' });
    expect(first.waysIn).toEqual({ app: 6, api: '<5', mcp: '<5' });
    expect(first.rewrites).toBe(5);
    expect(first.quickScans).toEqual({ signedIn: 0, signedOut: 7 });
    expect(second.reviews).toEqual({ quick: 0, full: 0, focused: 0, comparison: 5, batch: 0 });
    expect(second.waysIn).toEqual({ app: 5, api: 0, mcp: 0 });
    expect(second).toMatchObject({
      comparisons: '<5',
      shares: '<5',
      codeRedemptions: 5,
      coachingStarted: 6,
      reportsOpened: 5,
      pdfsDownloaded: '<5',
      quickScans: { signedIn: 5, signedOut: '<5' },
    });
  });

  it('totals the range from the raw counts, not from hidden cells', () => {
    expect(result.totals.reviews).toEqual({
      quick: '<5',
      full: 6,
      focused: 0,
      comparison: 5,
      batch: '<5',
    });
    expect(result.totals.waysIn).toEqual({ app: 11, api: '<5', mcp: '<5' });
    // 7 + 3: the day with 3 is hidden, the total is not.
    expect(result.totals.quickScans).toEqual({ signedIn: 5, signedOut: 10 });
  });

  it('gives every day of the range, quiet ones as nought', () => {
    const quiet = activityFigures(
      { from: '2026-11-01', to: '2026-11-03' },
      {
        reviews: [],
        facts: [],
        counts: [],
        redemptions: [],
      }
    );
    expect(quiet.days).toHaveLength(3);
    expect(quiet.days[1].reviews.full).toBe(0);
  });
});

describe('funnelFigures', () => {
  const RANGE = { from: '2026-11-01', to: '2026-11-30' };
  const MADE = at('2026-11-10T00:00:00.000Z');
  const hoursAfter = (h: number) => new Date(MADE.getTime() + h * 3600_000);
  const orgs = times(7, (i) => ({ id: `org_${i}`, createdAt: MADE }));
  const fact = (
    orgId: string,
    kind: FunnelFact['kind'],
    h: number,
    status: string | null = 'COMPLETED',
    overall: number | null = 50,
    setKind: FunnelFact['setKind'] = null
  ): FunnelFact => ({ orgId, kind, occurredAt: hoursAfter(h), status, overall, setKind });

  const facts: FunnelFact[] = [
    // Six workspaces get a first review, at 1 to 6 hours (median 3.5).
    ...times(6, (i) => fact(`org_${i}`, 'REVIEW', i + 1)),
    // Five of them a second, each 10 hours after its first: 11 to 15 (median 13).
    ...times(5, (i) => fact(`org_${i}`, 'REVIEW', i + 11, 'PARTIAL')),
    // Reviews with no report move nobody.
    fact('org_6', 'REVIEW', 1, 'FAILED'),
    fact('org_6', 'REVIEW', 2, 'CANCELLED'),
    // Rewrite or comparison: the earliest of either; a failed rewrite does not count.
    fact('org_0', 'REWRITE', 30),
    fact('org_0', 'COMPARISON', 20, null),
    fact('org_1', 'COMPARISON', 40, null),
    fact('org_2', 'REWRITE', 50),
    fact('org_3', 'REWRITE', 60, 'FAILED'),
    // Shares: four workspaces, hidden.
    ...times(4, (i) => fact(`org_${i}`, 'SHARE', 100)),
    // Another workspace's facts are not these workspaces'.
    ...times(5, () => fact('org_elsewhere', 'REVIEW', 1)),
  ];

  const result = funnelFigures(RANGE, orgs, facts);

  it('counts the workspaces at each step, with the median hours from sign-up', () => {
    expect(result.steps).toEqual([
      { step: 'signed_up', workspaces: 7, medianHoursFromSignUp: null },
      { step: 'first_review', workspaces: 6, medianHoursFromSignUp: 3.5 },
      { step: 'second_review', workspaces: 5, medianHoursFromSignUp: 13 },
      { step: 'rewrite_or_comparison', workspaces: '<5', medianHoursFromSignUp: null },
      { step: 'shared', workspaces: '<5', medianHoursFromSignUp: null },
    ]);
  });

  it('takes the earliest of a rewrite or a comparison', () => {
    const five = funnelFigures(RANGE, orgs, [
      ...facts,
      fact('org_4', 'COMPARISON', 70, null),
      fact('org_5', 'REWRITE', 80),
    ]);
    // org_0 at 20 (its comparison, before its rewrite), then 40, 50, 70, 80.
    expect(five.steps[3]).toEqual({
      step: 'rewrite_or_comparison',
      workspaces: 5,
      medianHoursFromSignUp: 50,
    });
  });

  it('counts a comparison only once a draft was scored, as a rewrite only once it completed', () => {
    const unscored = funnelFigures(RANGE, orgs, [
      ...facts,
      fact('org_4', 'COMPARISON', 70, null, null),
      fact('org_5', 'COMPARISON', 80, null, null),
    ]);
    expect(unscored.steps[3].workspaces).toBe('<5');
  });

  it('counts a comparison or batch as one review, never its members on their own', () => {
    const five = times(5, (i) => ({ id: `new_${i}`, createdAt: MADE }));
    const result = funnelFigures(RANGE, five, [
      // Each workspace's first action is a 3-draft comparison at hour 1: one review, not three.
      ...five.flatMap((o) => [
        ...times(3, () => fact(o.id, 'REVIEW', 1, 'COMPLETED', 50, 'COMPARISON')),
        fact(o.id, 'COMPARISON', 1),
      ]),
      // Then a batch at hour 5, its items made just before it (counted with it, not on their own).
      ...five.flatMap((o) => [
        ...times(4, () => fact(o.id, 'REVIEW', 5 - 1 / 3600, 'COMPLETED', 50, 'BATCH')),
        fact(o.id, 'BATCH', 5, null, null),
      ]),
    ]);
    expect(result.steps.slice(1, 4)).toEqual([
      { step: 'first_review', workspaces: 5, medianHoursFromSignUp: 1 },
      { step: 'second_review', workspaces: 5, medianHoursFromSignUp: 5 },
      { step: 'rewrite_or_comparison', workspaces: 5, medianHoursFromSignUp: 1 },
    ]);
  });

  it('counts a batch only when one of its items got a report', () => {
    const five = times(5, (i) => ({ id: `new_${i}`, createdAt: MADE }));
    const batchAt = (orgId: string, h: number) => fact(orgId, 'BATCH', h, null, null);
    const item = (orgId: string, h: number, status: string) =>
      fact(orgId, 'REVIEW', h, status, null, 'BATCH');
    const result = funnelFigures(RANGE, five, [
      // new_0: deleted while running, no item recorded.
      batchAt('new_0', 1),
      // new_1: every item failed.
      item('new_1', 1 - 1 / 3600, 'FAILED'),
      batchAt('new_1', 1),
      // new_2: a reported item, but made two minutes before: another batch's.
      item('new_2', 1 - 2 / 60, 'COMPLETED'),
      batchAt('new_2', 1),
      // new_3 and new_4: an item reported, made just before.
      item('new_3', 1 - 1 / 3600, 'PARTIAL'),
      batchAt('new_3', 1),
      item('new_4', 1, 'COMPLETED'),
      batchAt('new_4', 1),
    ]);
    expect(result.steps[1].workspaces).toBe('<5');
    // With new_0..2 dropped, exactly two workspaces reached it: add three more to show the count.
    const shown = funnelFigures(
      RANGE,
      [...five, ...times(3, (i) => ({ id: `more_${i}`, createdAt: MADE }))],
      [
        item('new_3', 1, 'PARTIAL'),
        batchAt('new_3', 1),
        item('new_4', 1, 'COMPLETED'),
        batchAt('new_4', 1),
        ...times(3, (i) => [item(`more_${i}`, 2, 'COMPLETED'), batchAt(`more_${i}`, 2)]).flat(),
        batchAt('new_0', 1),
        item('new_1', 1, 'FAILED'),
        batchAt('new_1', 1),
      ]
    );
    expect(shown.steps[1]).toEqual({
      step: 'first_review',
      workspaces: 5,
      medianHoursFromSignUp: 2,
    });
  });

  it('counts no review for a comparison with no scored draft, nor for its members', () => {
    const five = times(5, (i) => ({ id: `new_${i}`, createdAt: MADE }));
    const result = funnelFigures(RANGE, five, [
      ...five.flatMap((o) => [
        fact(o.id, 'REVIEW', 1, 'FAILED', null, 'COMPARISON'),
        fact(o.id, 'COMPARISON', 1, null, null),
      ]),
    ]);
    expect(result.steps[1].workspaces).toBe(0);
  });

  it('shows no workspaces as nought, with no median', () => {
    expect(funnelFigures(RANGE, [], []).steps.every((s) => s.workspaces === 0)).toBe(true);
  });
});

describe('liftFigures', () => {
  const RANGE = { from: '2026-11-01', to: '2026-11-30' };
  const appeals = (n: number) => ({ ethos: n, pathos: n, logos: n, kairos: n });
  const comparison = (version: string, base: number, draft: number): LiftFact => ({
    frameworkVersionId: version,
    baseOverall: base,
    overall: draft,
    baseAppeals: appeals(base),
    appeals: { ...appeals(draft), kairos: draft + 10 },
  });

  const facts: LiftFact[] = [
    // Version A: five comparisons, 20 → 60 each but one that went down.
    ...times(4, () => comparison('v_a', 20, 60)),
    comparison('v_a', 50, 40),
    // Version B: two, hidden.
    comparison('v_b', 10, 30),
    comparison('v_b', 10, 30),
    // No draft score, or no original: left out.
    { ...comparison('v_a', 20, 60), overall: null },
    { ...comparison('v_a', 20, 60), baseOverall: null },
    // Appeals that are not scores read as none, never cast.
    { ...comparison('v_c', 0, 0), appeals: 'nonsense', baseAppeals: null },
  ];
  const labels = new Map([
    ['v_a', 'Persuasion 0.6.0'],
    ['v_b', 'Persuasion 0.5.0'],
  ]);
  const result = liftFigures(RANGE, facts, labels);

  it('answers what the schema says', () => {
    expect(insightsLiftSchema.parse(result)).toEqual(result);
  });

  it('gives the overall lift from every comparison with an original and a scored draft', () => {
    // Bases 20×4, 50, 10, 10, 0 = 150 / 8; drafts 60×4, 40, 30, 30, 0 = 340 / 8.
    expect(result.overall).toEqual({
      comparisons: 8,
      base: 18.8,
      draft: 42.5,
      lift: 23.8,
      improved: 6,
    });
  });

  it('gives the lift by appeal from the comparisons with both sets of appeal scores', () => {
    const kairos = result.byAppeal.find((a) => a.appeal === 'kairos');
    // Seven have appeals: bases 20×4, 50, 10, 10 = 150 / 7; drafts (each +10) 70×4, 50, 40, 40 = 410 / 7.
    expect(kairos).toEqual({
      appeal: 'kairos',
      comparisons: 7,
      base: 21.4,
      draft: 58.6,
      lift: 37.1,
      // The one that went down overall ties on kairos (50 against 50).
      improved: 6,
    });
    expect(result.byAppeal.map((a) => a.appeal)).toEqual(['ethos', 'pathos', 'logos', 'kairos']);
  });

  it('gives each version by its label, hiding the means of one with under 5', () => {
    expect(result.byVersion).toEqual([
      {
        frameworkVersion: { id: 'v_b', label: 'Persuasion 0.5.0' },
        comparisons: '<5',
        base: null,
        draft: null,
        lift: null,
        improved: '<5',
      },
      {
        frameworkVersion: { id: 'v_a', label: 'Persuasion 0.6.0' },
        comparisons: 5,
        base: 26,
        draft: 56,
        lift: 30,
        improved: '<5',
      },
      {
        frameworkVersion: { id: 'v_c', label: 'v_c' },
        comparisons: '<5',
        base: null,
        draft: null,
        lift: null,
        improved: '<5',
      },
    ]);
  });
});

describe('frictionFigures', () => {
  const RANGE = { from: '2026-11-01', to: '2026-11-30' };
  const day = at('2026-11-10T00:00:00.000Z');
  const result = frictionFigures(RANGE, {
    reviews: [
      ...times(6, () => ({ status: 'COMPLETED', judgeFailures: 0, errorCode: null })),
      ...times(2, () => ({ status: 'PARTIAL', judgeFailures: 3, errorCode: null })),
      ...times(5, () => ({
        status: 'FAILED',
        judgeFailures: 0,
        errorCode: 'INSUFFICIENT_CREDITS',
      })),
      ...times(6, () => ({ status: 'FAILED', judgeFailures: 1, errorCode: 'ALL_JUDGES_FAILED' })),
      { status: 'CANCELLED', judgeFailures: null, errorCode: null },
    ],
    rewrites: [
      ...times(5, () => ({ status: 'COMPLETED', errorCode: null, coached: true })),
      ...times(2, () => ({ status: 'FAILED', errorCode: 'MODEL_ERROR', coached: false })),
    ],
    counts: [
      { day, metric: 'REVIEW_REFUSED_CREDITS', count: 3 },
      { day, metric: 'REVIEW_REFUSED_CREDITS', count: 2 },
      { day, metric: 'REWRITE_REFUSED_BUDGET', count: 1 },
      { day, metric: 'INTAKE_REFUSED', count: 8 },
      { day, metric: 'REVIEW_DELETED_SOON', count: 5 },
      { day, metric: 'REVIEW_DELETED_LATER', count: 4 },
      { day, metric: 'REVIEW_KEPT_NOWHERE', count: 12 },
      { day, metric: 'COACHING_STARTED', count: 9 },
      { day, metric: 'REPORT_OPENED', count: 50 },
    ],
  });

  it('counts reviews by how they ended, and their judge failures', () => {
    expect(result.reviews).toEqual({
      total: 20,
      completed: 6,
      partial: '<5',
      failed: 11,
      cancelled: '<5',
      withJudgeFailures: 8,
      judgeFailures: 12,
    });
  });

  it('lists failures by code, most first', () => {
    expect(result.reviewErrors).toEqual([
      { code: 'ALL_JUDGES_FAILED', count: 6 },
      { code: 'INSUFFICIENT_CREDITS', count: 5 },
    ]);
    expect(result.rewrites).toEqual({ total: 7, failed: '<5' });
    expect(result.rewriteErrors).toEqual([{ code: 'MODEL_ERROR', count: '<5' }]);
  });

  it('adds up the counted actions across workspaces before hiding', () => {
    expect(result.refusals).toEqual({
      reviewCredits: 5,
      reviewBudget: 0,
      rewriteCredits: 0,
      rewriteBudget: '<5',
    });
    expect(result.intakeRefused).toBe(8);
    expect(result.deleted).toEqual({ running: 0, soon: 5, later: '<5' });
    expect(result.keptNowhere).toBe(12);
    expect(result.coaching).toEqual({ started: 9, coachedRewrites: 5 });
  });
});

describe('retentionFigures', () => {
  // Weeks of 2026-11-16, -23 and -30.
  const RANGE = { from: '2026-11-18', to: '2026-12-02' };
  const cohortA = times(6, (i) => ({ id: `a${i}`, createdAt: at('2026-11-17T09:00:00.000Z') }));
  const cohortB = times(2, (i) => ({ id: `b${i}`, createdAt: at('2026-11-24T09:00:00.000Z') }));
  const active = (orgId: string, iso: string) => ({ orgId, occurredAt: at(iso) });

  const result = retentionFigures(
    RANGE,
    [...cohortA, ...cohortB, { id: 'early', createdAt: at('2026-11-01T00:00:00.000Z') }],
    [
      // Week 1: all of A, and two of them twice (counted once).
      ...cohortA.map((o) => active(o.id, '2026-11-18T00:00:00.000Z')),
      active('a0', '2026-11-19T00:00:00.000Z'),
      active('a1', '2026-11-22T23:59:59.000Z'),
      // Week 2: five of A, both of B, and a workspace made before the range.
      ...cohortA.slice(0, 5).map((o) => active(o.id, '2026-11-25T00:00:00.000Z')),
      ...cohortB.map((o) => active(o.id, '2026-11-26T00:00:00.000Z')),
      active('early', '2026-11-27T00:00:00.000Z'),
      // Week 3: one of A.
      active('a0', '2026-12-01T00:00:00.000Z'),
      // Before and after the weeks the range touches.
      active('a0', '2026-11-15T23:59:59.000Z'),
      active('a0', '2026-12-07T00:00:00.000Z'),
    ]
  );

  it('counts the workspaces active each week, once each', () => {
    expect(result.weeks).toEqual([
      { week: '2026-11-16', activeWorkspaces: 6 },
      { week: '2026-11-23', activeWorkspaces: 8 },
      { week: '2026-11-30', activeWorkspaces: '<5' },
    ]);
  });

  it('follows each cohort from the week it was made to the last week', () => {
    expect(result.cohorts).toEqual([
      { week: '2026-11-16', size: 6, active: [6, 5, '<5'] },
      { week: '2026-11-23', size: '<5', active: ['<5', 0] },
      { week: '2026-11-30', size: 0, active: [0] },
    ]);
  });
});

describe('feedbackFigures', () => {
  it('lists every kind, status and section in order, nought for none, hiding 1 to 4', () => {
    const result = feedbackFigures(
      { from: '2026-11-01', to: '2026-11-30' },
      {
        byKind: [
          { kind: 'REVIEW', count: 5 },
          { kind: 'BUG', count: 2 },
        ],
        byStatus: [{ status: 'NEW', count: 7 }],
        bySection: [
          { section: 'verdict', count: 5 },
          { section: null, count: 2 },
          // Not one of the report's sections: counted, as other.
          { section: 'Verdict', count: 1 },
          { section: 'retired', count: 4 },
        ],
      }
    );
    expect(result.total).toBe(7);
    expect(result.byKind).toEqual([
      { key: 'review', count: 5 },
      { key: 'rewrite', count: 0 },
      { key: 'request', count: 0 },
      { key: 'bug', count: '<5' },
      { key: 'praise', count: 0 },
      { key: 'other', count: 0 },
    ]);
    expect(result.byStatus).toEqual([
      { key: 'new', count: 7 },
      { key: 'triaged', count: 0 },
      { key: 'actioned', count: 0 },
      { key: 'wont_do', count: 0 },
    ]);
    expect(result.bySection[0]).toEqual({ key: 'verdict', count: 5 });
    expect(result.bySection.slice(-2)).toEqual([
      { key: 'none', count: '<5' },
      { key: 'other', count: 5 },
    ]);
  });
});

describe('workspaceFigures (t-124)', () => {
  const RANGE = { from: '2026-11-02', to: '2026-11-08' };
  const WORKSPACE = { id: 'cmorg1', name: 'Acme', createdAt: new Date('2026-10-01T00:00:00Z') };
  const fact = (overrides: Partial<WorkspaceFact>): WorkspaceFact => ({
    kind: 'REVIEW',
    occurredAt: new Date('2026-11-03T10:00:00Z'),
    status: 'COMPLETED',
    profile: 'full',
    setKind: null,
    via: 'APP',
    judgeFailures: 0,
    overall: null,
    baseOverall: null,
    projectId: null,
    coached: null,
    ...overrides,
  });
  const figures = (facts: WorkspaceFact[], counts: CountRow[] = [], projects = new Map()) =>
    workspaceFigures(RANGE, {
      workspace: WORKSPACE,
      firstActivity: null,
      lastActivity: null,
      facts,
      counts,
      projects,
    });

  it('counts exactly, never hiding 1 to 4', () => {
    const data = figures(
      [fact({}), fact({ profile: 'quick' })],
      [{ day: new Date('2026-11-04T00:00:00Z'), metric: 'INTAKE_REFUSED', count: 1 }]
    );
    expect(data.totals.reviews.full).toBe(1);
    expect(data.totals.reviews.quick).toBe(1);
    expect(data.totals.counted.intakeRefused).toBe(1);
    expect(insightsWorkspaceSchema.parse(data)).toEqual(data);
  });

  it('ignores facts and counts outside the range, at both edges', () => {
    const data = figures(
      [
        fact({ occurredAt: new Date('2026-11-01T23:59:59.999Z') }),
        fact({ occurredAt: new Date('2026-11-02T00:00:00.000Z') }),
        fact({ occurredAt: new Date('2026-11-08T23:59:59.999Z') }),
        fact({ occurredAt: new Date('2026-11-09T00:00:00.000Z') }),
      ],
      [
        { day: new Date('2026-11-01T00:00:00Z'), metric: 'REPORT_OPENED', count: 5 },
        { day: new Date('2026-11-08T00:00:00Z'), metric: 'REPORT_OPENED', count: 2 },
        { day: new Date('2026-11-09T00:00:00Z'), metric: 'REPORT_OPENED', count: 7 },
      ]
    );
    expect(data.totals.reviews.full).toBe(2);
    expect(data.totals.counted.reportsOpened).toBe(2);
  });

  it('means a week’s score over its reviews that ended with a report and a score', () => {
    const data = figures([
      fact({ overall: 40 }),
      fact({ status: 'PARTIAL', overall: 61 }),
      // Neither counts: no report, and no score.
      fact({ status: 'CANCELLED', overall: 90 }),
      fact({ overall: null }),
    ]);
    expect(data.weeks).toEqual([
      {
        week: '2026-11-02',
        reviews: 4,
        rewrites: 0,
        comparisons: 0,
        shares: 0,
        scored: 2,
        meanScore: 50.5,
      },
    ]);
  });

  it('lifts only comparisons with an original and a draft, and lists no project last', () => {
    const cmp = (projectId: string | null, base: number | null, draft: number | null) =>
      fact({ kind: 'COMPARISON', projectId, baseOverall: base, overall: draft });
    const data = figures(
      [
        cmp(null, 10, 30),
        cmp('p-b', 20, 25),
        cmp('p-a', 30, 20),
        cmp('p-gone', 10, 11),
        cmp('p-a', null, 50),
        cmp('p-a', 40, null),
      ],
      [],
      new Map([
        ['p-a', 'Alpha'],
        ['p-b', 'Beta'],
      ])
    );
    expect(data.totals.comparisons).toBe(6);
    expect(data.lift.overall.comparisons).toBe(4);
    expect(data.lift.byProject.map((r) => [r.project, r.comparisons, r.lift])).toEqual([
      [{ id: 'p-a', name: 'Alpha' }, 1, -10],
      [{ id: 'p-b', name: 'Beta' }, 1, 5],
      [{ id: 'p-gone', name: null }, 1, 1],
      [null, 1, 20],
    ]);
  });
});
