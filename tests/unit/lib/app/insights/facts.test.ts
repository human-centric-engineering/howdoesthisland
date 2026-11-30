/**
 * Tests: `recordInsightFacts` — what each finished row leaves for the
 * Insights page (t-120, `.context/app/insights.md`).
 *
 * The database is a small stateful fake: reviews with their judge runs and set
 * memberships, rewrites, shares, comparisons and batches, coaching facts, and
 * the facts themselves, with each fact's source column unique (as the schema
 * declares) and SET NULL when its row goes. It reads the `where` clauses the
 * code sends and throws on any it does not model, so each test asserts on the
 * facts left behind, not on the calls made. Every population holds rows the
 * pass must skip (live, another workspace's, already recorded), so a pass that
 * recorded everything, or nothing, fails.
 *
 * What only a real database shows (the `insightFact: null` relation filter,
 * the unique source columns under two passes at once, row isolation) was
 * checked by a smoke run against the development database.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/logging', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

type Status = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
interface Review {
  id: string;
  orgId: string;
  status: Status;
  requestedVia: 'APP' | 'API' | 'MCP';
  profile: string;
  frameworkVersionId: string;
  projectId: string | null;
  result: unknown;
  errorCode: string | null;
  createdAt: Date;
  completedAt: Date | null;
  failedJudges: number;
  /** Set while a cancelled run's judges may still land (t-58). */
  leaseExpiresAt: Date | null;
  /** The kind of set it was run for. */
  madeFor: 'COMPARISON' | 'BATCH' | null;
}
interface RewriteRow {
  id: string;
  orgId: string;
  assessmentId: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  focus: string;
  errorCode: string | null;
  createdAt: Date;
  completedAt: Date | null;
}
interface ShareRow {
  id: string;
  orgId: string;
  assessmentId: string;
  createdAt: Date;
}
interface SetRow {
  id: string;
  orgId: string;
  kind: 'COMPARISON' | 'BATCH';
  projectId: string | null;
  frameworkVersionId: string;
  createdAt: Date;
}
interface MemberRow {
  setId: string;
  assessmentId: string | null;
  reused: boolean;
}
interface FactRow {
  orgId: string;
  kind: string;
  assessmentId?: string | null;
  rewriteId?: string | null;
  setId?: string | null;
  shareId?: string | null;
  [key: string]: unknown;
}

const db = vi.hoisted(() => ({
  orgId: '',
  reviews: [] as Review[],
  rewrites: [] as RewriteRow[],
  shares: [] as ShareRow[],
  sets: [] as SetRow[],
  members: [] as MemberRow[],
  coachingFacts: [] as { orgId: string; sourceAssessmentId: string | null; createdAt: Date }[],
  facts: [] as FactRow[],
  failNextCreate: false,
  /** The next insert finds another pass has just written the same rows. */
  raceFirstCreate: false,
}));

const fake = vi.hoisted(() => {
  const SOURCES = ['assessmentId', 'rewriteId', 'setId', 'shareId'] as const;
  const allowed = (where: Record<string, unknown>, keys: string[]) => {
    for (const k of Object.keys(where)) {
      if (!keys.includes(k)) throw new Error(`fake does not model where.${k}`);
    }
  };
  const hasFact = (column: (typeof SOURCES)[number], id: string) =>
    db.facts.some((f) => f[column] === id);
  const noFact = (where: Record<string, unknown>) => {
    if (where.insightFact !== null) throw new Error('fake expects `insightFact: null`');
  };
  const inList = (clause: unknown, value: string | null) => {
    if (clause === undefined) return true;
    const c = clause as { in?: string[] };
    if (!Array.isArray(c.in)) throw new Error('fake models only `{ in: [...] }`');
    return value !== null && c.in.includes(value);
  };
  const statusIn = (clause: unknown, status: string) => {
    const c = clause as { in?: string[] };
    if (!Array.isArray(c.in)) throw new Error('fake models only `status: { in }`');
    return c.in.includes(status);
  };
  const page = <T extends { createdAt: Date }>(
    rows: T[],
    take: number | undefined,
    orderBy: unknown
  ) => {
    if (JSON.stringify(orderBy) !== JSON.stringify({ createdAt: 'asc' })) {
      throw new Error('fake models only `orderBy: { createdAt: asc }`');
    }
    return [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, take);
  };
  type Args = { where: Record<string, unknown>; take?: number; orderBy?: unknown };
  /**
   * The set filter the code sends for "ended": no member whose review is not
   * settled (`{ none: { assessment: { is: { NOT: settled } } } }`).
   */
  const settledOf = (members: unknown) => {
    const c = members as { none?: { assessment?: { is?: { NOT?: Record<string, unknown> } } } };
    const rule = c.none?.assessment?.is?.NOT;
    if (!rule || Object.keys(c).join() !== 'none') throw new Error('unmodelled members filter');
    return rule;
  };
  const ended = (set: SetRow, members: unknown) => {
    const rule = settledOf(members);
    return db.members
      .filter((m) => m.setId === set.id)
      .every((m) => {
        const r = db.reviews.find((x) => x.id === m.assessmentId);
        return !r || reviewMatches(r, rule);
      });
  };
  const holds = (set: SetRow, ids: string[]) =>
    db.members.some(
      (m) => m.setId === set.id && m.assessmentId !== null && ids.includes(m.assessmentId)
    );
  /** The three set `where`s the code sends: ended; named ids; ended and holding a review. */
  const setMatches = (set: SetRow, where: Record<string, unknown>) => {
    if (where.id !== undefined) {
      return inList(where.id, set.id) && (where.kind === undefined || where.kind === set.kind);
    }
    if (where.members !== undefined) return ended(set, where.members);
    const and = where.AND as [
      Record<string, unknown>,
      { members: { some: { assessmentId: { in: string[] } } } },
    ];
    if (!Array.isArray(and)) throw new Error('unmodelled set filter');
    return ended(set, and[0].members) && holds(set, and[1].members.some.assessmentId.in);
  };
  /**
   * A review's `where`: scoped (`id` and `status: { in }`), or the shared
   * settled rule (`status: { notIn }` with its lease-or-old-cancel `OR`).
   */
  const reviewMatches = (r: Review, where: Record<string, unknown>) => {
    if (where.id !== undefined) return inList(where.id, r.id) && statusIn(where.status, r.status);
    const status = where.status as { notIn?: string[] };
    const or = where.OR as [{ leaseExpiresAt: null }, { completedAt: { lt: Date } }];
    if (!status?.notIn || !Array.isArray(or) || or[0].leaseExpiresAt !== null) {
      throw new Error('fake models only the settled rule for a full pass');
    }
    return (
      !status.notIn.includes(r.status) &&
      (r.leaseExpiresAt === null ||
        (r.completedAt !== null && r.completedAt < or[1].completedAt.lt))
    );
  };
  return {
    assessment: {
      findMany: vi.fn(({ where, take, orderBy }: Args) => {
        allowed(where, ['orgId', 'status', 'insightFact', 'id', 'OR']);
        noFact(where);
        const rows = db.reviews.filter(
          (r) =>
            r.orgId === where.orgId && !hasFact('assessmentId', r.id) && reviewMatches(r, where)
        );
        return Promise.resolve(
          page(rows, take, orderBy).map((r) => ({
            ...r,
            judgeRuns: Array.from({ length: r.failedJudges }, (_, i) => ({ id: `${r.id}-j${i}` })),
          }))
        );
      }),
    },
    rewrite: {
      findMany: vi.fn(({ where, take, orderBy }: Args) => {
        allowed(where, ['orgId', 'status', 'insightFact', 'assessmentId']);
        noFact(where);
        const rows = db.rewrites.filter(
          (r) =>
            r.orgId === where.orgId &&
            // A delete's pass takes every rewrite of the review; a full pass only ended ones.
            (where.status === undefined && where.assessmentId !== undefined
              ? true
              : statusIn(where.status, r.status)) &&
            !hasFact('rewriteId', r.id) &&
            inList(where.assessmentId, r.assessmentId)
        );
        return Promise.resolve(page(rows, take, orderBy));
      }),
    },
    reportShare: {
      findMany: vi.fn(({ where, take, orderBy }: Args) => {
        allowed(where, ['orgId', 'insightFact', 'assessmentId']);
        noFact(where);
        const rows = db.shares.filter(
          (s) =>
            s.orgId === where.orgId &&
            !hasFact('shareId', s.id) &&
            inList(where.assessmentId, s.assessmentId)
        );
        return Promise.resolve(page(rows, take, orderBy));
      }),
    },
    assessmentSet: {
      findMany: vi.fn(({ where, take, orderBy }: Args) => {
        allowed(where, ['orgId', 'insightFact', 'members', 'id', 'kind', 'AND']);
        noFact(where);
        const rows = db.sets.filter(
          (s) => s.orgId === where.orgId && !hasFact('setId', s.id) && setMatches(s, where)
        );
        return Promise.resolve(
          page(rows, take, orderBy).map((s) => ({
            ...s,
            members: db.members
              .filter((m) => m.setId === s.id)
              .map((m) => {
                const r = db.reviews.find((x) => x.id === m.assessmentId);
                return {
                  reused: m.reused,
                  assessment: r ? { status: r.status, result: r.result } : null,
                };
              }),
          }))
        );
      }),
    },
    coachingFact: {
      groupBy: vi.fn(({ where }: { where: Record<string, unknown> }) => {
        allowed(where, ['orgId', 'sourceAssessmentId']);
        const ids = (where.sourceAssessmentId as { in: string[] }).in;
        const first = new Map<string, Date>();
        for (const f of db.coachingFacts) {
          if (f.orgId !== where.orgId || !f.sourceAssessmentId) continue;
          if (!ids.includes(f.sourceAssessmentId)) continue;
          const seen = first.get(f.sourceAssessmentId);
          if (!seen || f.createdAt < seen) first.set(f.sourceAssessmentId, f.createdAt);
        }
        return Promise.resolve(
          [...first].map(([sourceAssessmentId, createdAt]) => ({
            sourceAssessmentId,
            _min: { createdAt },
          }))
        );
      }),
    },
    insightFact: {
      createMany: vi.fn(
        ({ data, skipDuplicates }: { data: FactRow[]; skipDuplicates?: boolean }) => {
          if (db.failNextCreate) {
            db.failNextCreate = false;
            return Promise.reject(new Error('database is down'));
          }
          if (!skipDuplicates) throw new Error('fake expects skipDuplicates');
          if (db.raceFirstCreate) {
            db.raceFirstCreate = false;
            db.facts.push(...data.map((row) => ({ ...row })));
            return Promise.resolve({ count: 0 });
          }
          let count = 0;
          for (const row of data) {
            const set = SOURCES.filter((c) => row[c] != null);
            if (set.length !== 1) throw new Error('a fact names exactly one source at write');
            // The unique source column: a duplicate is skipped, as ON CONFLICT DO NOTHING.
            if (hasFact(set[0], row[set[0]] as string)) continue;
            db.facts.push({ ...row });
            count++;
          }
          return Promise.resolve({ count });
        }
      ),
    },
    /** A row deleted: its fact's source column goes null (SET NULL), and cascades follow. */
    dropReview(id: string) {
      db.reviews = db.reviews.filter((r) => r.id !== id);
      const rewrites = new Set(db.rewrites.filter((r) => r.assessmentId === id).map((r) => r.id));
      const shares = new Set(db.shares.filter((s) => s.assessmentId === id).map((s) => s.id));
      db.rewrites = db.rewrites.filter((r) => !rewrites.has(r.id));
      db.shares = db.shares.filter((s) => !shares.has(s.id));
      for (const m of db.members) if (m.assessmentId === id) m.assessmentId = null;
      for (const f of db.facts) {
        if (f.assessmentId === id) f.assessmentId = null;
        if (f.rewriteId && rewrites.has(f.rewriteId)) f.rewriteId = null;
        if (f.shareId && shares.has(f.shareId)) f.shareId = null;
      }
    },
  };
});

vi.mock('@/lib/db/client', () => ({ prisma: fake }));
vi.mock('@/lib/tenancy/context', () => ({
  requireOrgId: () => {
    if (!db.orgId) throw new Error('no tenant scope');
    return db.orgId;
  },
}));

import {
  FACTS_BATCH,
  lift,
  recordFactsBeforeDelete,
  recordInsightFacts,
} from '@/lib/app/insights/facts';
import { logger } from '@/lib/logging';

const A = 'org-a';
const B = 'org-b';
const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 10, day, hour));
const result = (overall: number, ethos = 50, pathos = 50, logos = 50, kairos = 50) => ({
  scores: { overall, band: 'b', ethos, pathos, logos, kairos, balance_index: 0 },
});

function review(id: string, over: Partial<Review> = {}): Review {
  return {
    id,
    orgId: A,
    status: 'COMPLETED',
    requestedVia: 'APP',
    profile: 'full',
    frameworkVersionId: 'fv-1',
    projectId: null,
    result: result(60),
    errorCode: null,
    createdAt: at(10),
    completedAt: at(10, 10),
    failedJudges: 0,
    leaseExpiresAt: null,
    madeFor: null,
    ...over,
  };
}

/** Facts of one kind, keyed by their source, without the columns every fact has. */
function factsOf(kind: string) {
  return db.facts.filter((f) => f.kind === kind);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.orgId = A;
  db.reviews = [];
  db.rewrites = [];
  db.shares = [];
  db.sets = [];
  db.members = [];
  db.coachingFacts = [];
  db.facts = [];
  db.failNextCreate = false;
  db.raceFirstCreate = false;
});

describe('recordInsightFacts: reviews', () => {
  it('records each ended review with its kind, way in, scores and failures, and skips live ones and other workspaces', async () => {
    db.reviews = [
      review('r-done', { result: result(72, 80, 60, 70, 55), projectId: 'p-1', profile: 'quick' }),
      review('r-failed', {
        status: 'FAILED',
        result: null,
        requestedVia: 'MCP',
        errorCode: 'BUDGET_EXCEEDED',
        failedJudges: 2,
        completedAt: null,
        createdAt: at(11),
      }),
      review('r-partial', {
        status: 'PARTIAL',
        requestedVia: 'API',
        failedJudges: 1,
        createdAt: at(12),
      }),
      review('r-running', { status: 'RUNNING', completedAt: null }),
      review('r-queued', { status: 'QUEUED', completedAt: null }),
      review('r-other', { orgId: B }),
    ];

    const wrote = await recordInsightFacts();

    expect(wrote).toEqual({ reviews: 3, rewrites: 0, sets: 0, shares: 0 });
    const byId = new Map(factsOf('REVIEW').map((f) => [f.assessmentId, f]));
    expect([...byId.keys()].sort()).toEqual(['r-done', 'r-failed', 'r-partial']);
    expect(byId.get('r-done')).toMatchObject({
      orgId: A,
      occurredAt: at(10),
      finishedAt: at(10, 10),
      status: 'COMPLETED',
      via: 'APP',
      profile: 'quick',
      setKind: null,
      frameworkVersionId: 'fv-1',
      projectId: 'p-1',
      overall: 72,
      appeals: { ethos: 80, pathos: 60, logos: 70, kairos: 55 },
      judgeFailures: 0,
      errorCode: null,
    });
    // A failed run has no scores: its appeals are left out (SQL NULL), not `{}`.
    expect(byId.get('r-failed')).toMatchObject({
      status: 'FAILED',
      via: 'MCP',
      overall: null,
      appeals: undefined,
      judgeFailures: 2,
      errorCode: 'BUDGET_EXCEEDED',
      finishedAt: null,
    });
    expect(byId.get('r-partial')).toMatchObject({
      status: 'PARTIAL',
      via: 'API',
      judgeFailures: 1,
    });
  });

  it('records the kind of set a review was run for, from the review, so it outlives the set', async () => {
    db.reviews = [
      review('original'),
      review('draft', { madeFor: 'COMPARISON' }),
      review('item', { madeFor: 'BATCH' }),
    ];
    // The sets were deleted before the pass: their members went with them.
    db.sets = [];
    db.members = [];

    await recordInsightFacts();

    const kind = new Map(factsOf('REVIEW').map((f) => [f.assessmentId, f.setKind]));
    expect(kind.get('original')).toBeNull();
    expect(kind.get('draft')).toBe('COMPARISON');
    expect(kind.get('item')).toBe('BATCH');
  });

  it('waits for a cancelled review to settle, as the purge does, but records one being deleted as it stands', async () => {
    // Cancelled a minute ago with judges still out: its lease is held.
    const now = Date.now();
    db.reviews = [
      review('cancelled', {
        status: 'CANCELLED',
        leaseExpiresAt: new Date(now + 60_000),
        completedAt: new Date(now - 60_000),
        failedJudges: 0,
      }),
    ];

    await recordInsightFacts();
    expect(db.facts).toHaveLength(0);

    // A judge failed as it landed, and the run cleared the lease.
    db.reviews[0].failedJudges = 1;
    db.reviews[0].leaseExpiresAt = null;
    await recordInsightFacts();
    expect(factsOf('REVIEW')).toEqual([
      expect.objectContaining({ status: 'CANCELLED', judgeFailures: 1 }),
    ]);

    // Deleting one that has not settled records it as it stands.
    db.reviews.push(
      review('going', { status: 'CANCELLED', leaseExpiresAt: new Date(now + 60_000) })
    );
    await recordFactsBeforeDelete({ assessmentIds: ['going'] });
    expect(factsOf('REVIEW').map((f) => f.assessmentId)).toContain('going');
  });

  it('records a review once it ends, and never twice', async () => {
    db.reviews = [review('r-1', { status: 'RUNNING', completedAt: null })];

    expect((await recordInsightFacts()).reviews).toBe(0);
    expect(db.facts).toHaveLength(0);

    db.reviews[0].status = 'COMPLETED';
    db.reviews[0].completedAt = at(10, 11);
    expect((await recordInsightFacts()).reviews).toBe(1);

    const again = await recordInsightFacts();
    expect(again).toEqual({ reviews: 0, rewrites: 0, sets: 0, shares: 0 });
    // No write at all when nothing is new.
    expect(fake.insightFact.createMany).toHaveBeenCalledTimes(1);
    expect(db.facts).toHaveLength(1);
  });

  it('reads past one batch, so a workspace with a backlog is backfilled in one pass', async () => {
    db.reviews = Array.from({ length: FACTS_BATCH + 3 }, (_, i) =>
      review(`r-${i}`, { createdAt: new Date(at(1).getTime() + i * 1000) })
    );

    const wrote = await recordInsightFacts();

    expect(wrote.reviews).toBe(FACTS_BATCH + 3);
    expect(new Set(factsOf('REVIEW').map((f) => f.assessmentId)).size).toBe(FACTS_BATCH + 3);
  });

  it('carries on past a round another pass recorded first, rather than stopping short', async () => {
    db.reviews = Array.from({ length: FACTS_BATCH + 3 }, (_, i) =>
      review(`r-${i}`, { createdAt: new Date(at(1).getTime() + i * 1000) })
    );
    // Another pass (the tick beside the purge) inserts this pass's first round first.
    db.raceFirstCreate = true;

    await recordInsightFacts();

    expect(new Set(factsOf('REVIEW').map((f) => f.assessmentId)).size).toBe(FACTS_BATCH + 3);
  });

  it('runs in the workspace scope, and refuses with none', async () => {
    db.orgId = '';
    await expect(recordInsightFacts()).rejects.toThrow('no tenant scope');
  });
});

describe('recordInsightFacts: rewrites and shares', () => {
  it('records ended rewrites with their focus, and whether coaching came first', async () => {
    db.reviews = [review('r-1'), review('r-2')];
    db.rewrites = [
      {
        id: 'w-coached',
        orgId: A,
        assessmentId: 'r-1',
        status: 'COMPLETED',
        focus: 'ethos',
        errorCode: null,
        createdAt: at(10, 12),
        completedAt: at(10, 13),
      },
      {
        id: 'w-before',
        orgId: A,
        assessmentId: 'r-1',
        status: 'FAILED',
        focus: 'balanced',
        errorCode: 'PROVIDER_ERROR',
        createdAt: at(10, 10),
        completedAt: null,
      },
      {
        id: 'w-plain',
        orgId: A,
        assessmentId: 'r-2',
        status: 'COMPLETED',
        focus: 'balanced',
        errorCode: null,
        createdAt: at(10, 12),
        completedAt: at(10, 12),
      },
      {
        id: 'w-running',
        orgId: A,
        assessmentId: 'r-2',
        status: 'RUNNING',
        focus: 'balanced',
        errorCode: null,
        createdAt: at(10, 12),
        completedAt: null,
      },
    ];
    // Coaching on r-1 at 11:00: the 12:00 rewrite is coached, the 10:00 one is not.
    db.coachingFacts = [{ orgId: A, sourceAssessmentId: 'r-1', createdAt: at(10, 11) }];

    await recordInsightFacts();

    const byId = new Map(factsOf('REWRITE').map((f) => [f.rewriteId, f]));
    expect([...byId.keys()].sort()).toEqual(['w-before', 'w-coached', 'w-plain']);
    expect(byId.get('w-coached')).toMatchObject({
      status: 'COMPLETED',
      focus: 'ethos',
      coached: true,
      occurredAt: at(10, 12),
    });
    expect(byId.get('w-before')).toMatchObject({
      status: 'FAILED',
      coached: false,
      errorCode: 'PROVIDER_ERROR',
    });
    expect(byId.get('w-plain')).toMatchObject({ coached: false });
  });

  it('records no rewrite still running, even when its review is being deleted', async () => {
    db.reviews = [review('r-1')];
    db.rewrites = [
      {
        id: 'w-running',
        orgId: A,
        assessmentId: 'r-1',
        status: 'RUNNING',
        focus: 'balanced',
        errorCode: null,
        createdAt: at(10, 11),
        completedAt: null,
      },
    ];

    await recordFactsBeforeDelete({ assessmentIds: ['r-1'] });

    // The review is recorded; the rewrite had nothing final to record.
    expect(factsOf('REVIEW')).toHaveLength(1);
    expect(factsOf('REWRITE')).toHaveLength(0);
  });

  it("records every share of a review being deleted, past one round's worth", async () => {
    db.reviews = [review('r-1')];
    db.shares = Array.from({ length: FACTS_BATCH + 2 }, (_, i) => ({
      id: `s-${i}`,
      orgId: A,
      assessmentId: 'r-1',
      createdAt: new Date(at(11).getTime() + i * 1000),
    }));

    await recordFactsBeforeDelete({ assessmentIds: ['r-1'] });

    expect(factsOf('SHARE')).toHaveLength(FACTS_BATCH + 2);
  });

  it('records each share link as it is made', async () => {
    db.reviews = [review('r-1')];
    db.shares = [
      { id: 's-1', orgId: A, assessmentId: 'r-1', createdAt: at(12) },
      { id: 's-other', orgId: B, assessmentId: 'r-x', createdAt: at(12) },
    ];

    await recordInsightFacts();

    expect(factsOf('SHARE')).toEqual([
      expect.objectContaining({ orgId: A, shareId: 's-1', occurredAt: at(12) }),
    ]);
  });
});

describe('recordInsightFacts: comparisons and batches', () => {
  function comparison(
    members: { id: string; reused: boolean; overall: number | null; status?: Status }[]
  ) {
    db.sets.push({
      id: 'cmp',
      orgId: A,
      kind: 'COMPARISON',
      projectId: 'p-1',
      frameworkVersionId: 'fv-2',
      createdAt: at(15),
    });
    for (const m of members) {
      db.reviews.push(
        review(m.id, {
          status: m.status ?? 'COMPLETED',
          result: m.overall === null ? null : result(m.overall, m.overall, 40, 40, 40),
        })
      );
      db.members.push({ setId: 'cmp', assessmentId: m.id, reused: m.reused });
    }
  }

  it("records a comparison's lift: the original against the best new draft", async () => {
    comparison([
      { id: 'orig', reused: true, overall: 17 },
      { id: 'd-1', reused: false, overall: 52 },
      { id: 'd-2', reused: false, overall: 69 },
    ]);

    await recordInsightFacts();

    expect(factsOf('COMPARISON')).toEqual([
      expect.objectContaining({
        setId: 'cmp',
        occurredAt: at(15),
        projectId: 'p-1',
        frameworkVersionId: 'fv-2',
        members: 3,
        baseOverall: 17,
        overall: 69,
        baseAppeals: { ethos: 17, pathos: 40, logos: 40, kairos: 40 },
        appeals: { ethos: 69, pathos: 40, logos: 40, kairos: 40 },
      }),
    ]);
  });

  it('waits for every review in the set to end', async () => {
    comparison([
      { id: 'orig', reused: true, overall: 17 },
      { id: 'd-1', reused: false, overall: null, status: 'RUNNING' },
    ]);

    await recordInsightFacts();
    expect(factsOf('COMPARISON')).toHaveLength(0);

    const draft = db.reviews.find((r) => r.id === 'd-1')!;
    draft.status = 'COMPLETED';
    draft.result = result(69);
    await recordInsightFacts();
    expect(factsOf('COMPARISON')).toEqual([
      expect.objectContaining({ baseOverall: 17, overall: 69 }),
    ]);
  });

  it('records a comparison being deleted as it stands, even with a review still running', async () => {
    comparison([
      { id: 'orig', reused: true, overall: 17 },
      { id: 'd-1', reused: false, overall: null, status: 'RUNNING' },
    ]);

    await recordFactsBeforeDelete({ setIds: ['cmp'] });

    expect(factsOf('COMPARISON')).toEqual([
      expect.objectContaining({ setId: 'cmp', members: 2, baseOverall: 17, overall: null }),
    ]);
  });

  it('records nothing early for a set of another kind than the delete is for', async () => {
    comparison([
      { id: 'orig', reused: true, overall: 17 },
      { id: 'd-1', reused: false, overall: null, status: 'RUNNING' },
    ]);

    // DELETE /batches/<a comparison's id>: refused as 404, so nothing is recorded.
    await recordFactsBeforeDelete({ setIds: ['cmp'], setKind: 'BATCH' });
    expect(factsOf('COMPARISON')).toHaveLength(0);

    await recordFactsBeforeDelete({ setIds: ['cmp'], setKind: 'COMPARISON' });
    expect(factsOf('COMPARISON')).toHaveLength(1);
  });

  it('leaves a running comparison for later when only one of its reviews is being deleted', async () => {
    comparison([
      { id: 'd-1', reused: false, overall: 40 },
      { id: 'd-2', reused: false, overall: null, status: 'RUNNING' },
    ]);

    await recordFactsBeforeDelete({ assessmentIds: ['d-1'] });

    expect(factsOf('COMPARISON')).toHaveLength(0);
    expect(factsOf('REVIEW').map((f) => f.assessmentId)).toEqual(['d-1']);
  });

  it('waits for a cancelled draft to settle before recording its comparison', async () => {
    comparison([
      { id: 'orig', reused: true, overall: 17 },
      { id: 'd-1', reused: false, overall: 40, status: 'CANCELLED' },
    ]);
    const draft = db.reviews.find((r) => r.id === 'd-1')!;
    draft.leaseExpiresAt = new Date(Date.now() + 60_000);
    draft.completedAt = new Date();

    await recordInsightFacts();
    expect(factsOf('COMPARISON')).toHaveLength(0);

    // Its last judge lands and lifts the score; the run clears the lease.
    draft.result = result(55);
    draft.leaseExpiresAt = null;
    await recordInsightFacts();
    expect(factsOf('COMPARISON')).toEqual([
      expect.objectContaining({ baseOverall: 17, overall: 55 }),
    ]);
  });

  it('records a batch with its size and no lift', async () => {
    db.sets = [
      {
        id: 'bat',
        orgId: A,
        kind: 'BATCH',
        projectId: null,
        frameworkVersionId: 'fv-1',
        createdAt: at(16),
      },
    ];
    db.reviews = [review('i-1'), review('i-2')];
    db.members = [
      { setId: 'bat', assessmentId: 'i-1', reused: false },
      { setId: 'bat', assessmentId: 'i-2', reused: false },
    ];

    await recordInsightFacts();

    const [fact] = factsOf('BATCH');
    expect(fact).toMatchObject({ setId: 'bat', members: 2, occurredAt: at(16) });
    expect(fact).not.toHaveProperty('baseOverall');
  });
});

describe('lift', () => {
  const m = (reused: boolean, overall: number | null) => ({
    reused,
    assessment: { status: 'COMPLETED' as const, result: overall === null ? null : result(overall) },
  });

  it('has no base for a comparison of new drafts only', () => {
    expect(lift([m(false, 40), m(false, 55)])).toMatchObject({ baseOverall: null, overall: 55 });
  });

  it('has no base once the original was purged, and no draft when none scored', () => {
    expect(lift([{ reused: true, assessment: null }, m(false, 61)])).toMatchObject({
      baseOverall: null,
      overall: 61,
    });
    expect(lift([m(true, 17), m(false, null)])).toMatchObject({ baseOverall: 17, overall: null });
  });
});

describe('the figures outlive their rows', () => {
  it('keeps every fact after its review, rewrite and share are deleted, and a later pass writes nothing', async () => {
    db.reviews = [review('r-1')];
    db.rewrites = [
      {
        id: 'w-1',
        orgId: A,
        assessmentId: 'r-1',
        status: 'COMPLETED',
        focus: 'balanced',
        errorCode: null,
        createdAt: at(10, 11),
        completedAt: at(10, 11),
      },
    ];
    db.shares = [{ id: 's-1', orgId: A, assessmentId: 'r-1', createdAt: at(10, 12) }];
    await recordInsightFacts();
    const before = db.facts.map((f) => ({
      kind: f.kind,
      occurredAt: f.occurredAt,
      overall: f.overall,
    }));
    expect(before).toHaveLength(3);

    // The purge (or a writer) deletes the review; its rewrite and share go with it.
    fake.dropReview('r-1');
    expect(db.reviews).toHaveLength(0);
    await recordInsightFacts();

    expect(
      db.facts.map((f) => ({ kind: f.kind, occurredAt: f.occurredAt, overall: f.overall }))
    ).toEqual(before);
    expect(
      db.facts.every((f) => f.assessmentId == null && f.rewriteId == null && f.shareId == null)
    ).toBe(true);
  });
});

describe('scoped passes and recordFactsBeforeDelete', () => {
  it('records only the named review and what hangs off it', async () => {
    db.reviews = [review('r-1'), review('r-2')];
    db.shares = [
      { id: 's-1', orgId: A, assessmentId: 'r-1', createdAt: at(12) },
      { id: 's-2', orgId: A, assessmentId: 'r-2', createdAt: at(12) },
    ];
    db.sets = [
      {
        id: 'cmp',
        orgId: A,
        kind: 'COMPARISON',
        projectId: null,
        frameworkVersionId: 'fv-1',
        createdAt: at(10),
      },
    ];
    db.members = [{ setId: 'cmp', assessmentId: 'r-1', reused: false }];

    await recordFactsBeforeDelete({ assessmentIds: ['r-1'] });

    expect(db.facts.map((f) => f.assessmentId ?? f.shareId ?? f.setId).sort()).toEqual([
      'cmp',
      'r-1',
      's-1',
    ]);
  });

  it('records a named set alone', async () => {
    db.reviews = [review('r-1')];
    db.sets = [
      {
        id: 'bat',
        orgId: A,
        kind: 'BATCH',
        projectId: null,
        frameworkVersionId: 'fv-1',
        createdAt: at(10),
      },
      {
        id: 'bat-2',
        orgId: A,
        kind: 'BATCH',
        projectId: null,
        frameworkVersionId: 'fv-1',
        createdAt: at(10),
      },
    ];
    db.members = [{ setId: 'bat', assessmentId: 'r-1', reused: false }];

    await recordFactsBeforeDelete({ setIds: ['bat'] });

    expect(db.facts.map((f) => f.setId)).toEqual(['bat']);
  });

  it('logs and swallows a failure, so the delete goes ahead', async () => {
    db.reviews = [review('r-1')];
    db.failNextCreate = true;

    await expect(recordFactsBeforeDelete({ assessmentIds: ['r-1'] })).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(
      'Insights: could not record facts before a delete; deleting anyway',
      expect.objectContaining({ assessmentIds: ['r-1'] })
    );
  });
});
