/**
 * A small stateful fake of the tables the facts service reads and writes
 * (t-109): `project`, `assessment` and `coachingFact` (B9: the reach is
 * evaluated over a population, not echoed back by a mock).
 *
 * `where` honours equality, `null`, `{ in }`, `OR` and `AND`, so a reach
 * query is evaluated as Postgres would. `orderBy` takes a list of one-key
 * orders, `reach` sorted by the enum's declared order. A row is returned with
 * its `originProject` (`{ id, name }` or `null`), whatever is selected.
 *
 * Writes check what the database does: `app_coaching_fact_reach_project`
 * (`projectId` set exactly for `PROJECT` reach) throws, as the CHECK would,
 * so a test proves the service never writes a row Postgres would refuse.
 */
import { vi } from 'vitest';

export type Row = Record<string, unknown>;

export interface FactsState {
  projects: Row[];
  assessments: Row[];
  facts: Row[];
}

export function emptyFactsState(): FactsState {
  return { projects: [], assessments: [], facts: [] };
}

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Row[]).some((w) => matches(row, w));
    if (key === 'AND') return (cond as Row[]).every((w) => matches(row, w));
    if (cond === null) return row[key] === null || row[key] === undefined;
    if (cond && typeof cond === 'object' && 'in' in cond) {
      return (cond as { in: unknown[] }).in.includes(row[key]);
    }
    return row[key] === cond;
  });
}

const REACH_ORDER = ['PROJECT', 'PROJECTS', 'WORKSPACE'];

function ordered(rows: Row[], orderBy: Array<Record<string, 'asc' | 'desc'>> = []): Row[] {
  const key = (field: string, value: unknown): number | string =>
    field === 'reach'
      ? REACH_ORDER.indexOf(String(value))
      : value instanceof Date
        ? value.getTime()
        : (value as number | string);
  return [...rows].sort((a, b) => {
    for (const order of orderBy) {
      const [field, dir] = Object.entries(order)[0] ?? [];
      if (!field) continue;
      const x = key(field, a[field]);
      const y = key(field, b[field]);
      if (x === y) continue;
      return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1);
    }
    return 0;
  });
}

/** Throws as `app_coaching_fact_reach_project` would. */
function checkReach(row: Row): void {
  const own = row.reach === 'PROJECT';
  const named = row.projectId !== null && row.projectId !== undefined;
  if (own !== named) {
    throw new Error(
      'new row for relation "app_coaching_fact" violates check constraint "app_coaching_fact_reach_project"'
    );
  }
}

export function factTables(state: FactsState) {
  let seq = 0;
  const view = (row: Row): Row => {
    const origin = state.projects.find((p) => p.id === row.originProjectId);
    return {
      ...row,
      originProject: origin ? { id: origin.id, name: origin.name } : null,
    };
  };
  const client = {
    project: {
      findFirst: vi.fn(
        async ({ where }: { where: Row }) => state.projects.find((r) => matches(r, where)) ?? null
      ),
    },
    assessment: {
      /**
       * `deleteFact`'s read: `orgId`, and a review whose stored record names
       * the fact (`projectContext: { path: ['facts'], array_contains: [{ id }] }`),
       * as Postgres's `@>` on that path answers it.
       */
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { orgId: string; projectContext: { path: string[]; array_contains: Row[] } };
        }) => {
          const wanted = where.projectContext.array_contains;
          return state.assessments.filter((review) => {
            const facts = (review.projectContext as { facts?: Row[] } | null | undefined)?.facts;
            return (
              review.orgId === where.orgId &&
              Array.isArray(facts) &&
              wanted.every((w) =>
                facts.some((f) => Object.entries(w).every(([k, v]) => f[k] === v))
              )
            );
          });
        }
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const hit = state.assessments.filter((r) => matches(r, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      }),
      findFirst: vi.fn(
        async ({ where }: { where: Row }) =>
          state.assessments.find((r) => matches(r, where)) ?? null
      ),
    },
    coachingFact: {
      findMany: vi.fn(
        async ({
          where,
          orderBy,
          take,
        }: {
          where?: Row;
          orderBy?: Array<Record<string, 'asc' | 'desc'>>;
          take?: number;
        }) => {
          const rows = ordered(
            state.facts.filter((r) => matches(r, where)),
            orderBy
          );
          return rows.slice(0, take ?? rows.length).map(view);
        }
      ),
      findFirst: vi.fn(async ({ where }: { where: Row }) => {
        const row = state.facts.find((r) => matches(r, where));
        return row ? view(row) : null;
      }),
      count: vi.fn(
        async ({ where }: { where: Row }) => state.facts.filter((r) => matches(r, where)).length
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        seq += 1;
        const now = new Date(Date.UTC(2026, 10, 28, 12, 0, seq));
        const row = { id: `fact-new-${seq}`, createdAt: now, updatedAt: now, ...data };
        checkReach(row);
        state.facts.push(row);
        return view(row);
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const hit = state.facts.filter((r) => matches(r, where));
        for (const row of hit) {
          const next = { ...row, ...data, updatedAt: new Date() };
          checkReach(next);
          Object.assign(row, next);
        }
        return { count: hit.length };
      }),
      deleteMany: vi.fn(async ({ where }: { where: Row }) => {
        const before = state.facts.length;
        state.facts = state.facts.filter((r) => !matches(r, where));
        return { count: before - state.facts.length };
      }),
    },
  };
  return {
    ...client,
    // One transaction at a time, on the same store: a throw inside it
    // stops before the writes that follow, as a rollback would leave them.
    $transaction: vi.fn(async (fn: (tx: typeof client) => Promise<unknown>) => fn(client)),
  };
}
