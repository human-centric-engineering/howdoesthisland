/**
 * Tests: what erasing a writer does to their feedback (t-114).
 *
 * Real: the privacy registry and core's detectors (rules and known values),
 * which do the finding. Replaced: the erasure transaction, by a small fake of
 * `feedbackReport` and `user` that honours `where`, holding two writers'
 * reports so a scrub that reached past its writer would show.
 *
 * @see lib/app/feedback/erasure.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

// The suite pins this seam to Sunrise's empty default (tests/setup.ts); this
// file is about the fork's own registration.
vi.unmock('@/lib/app/erasure');
vi.mock('@/lib/app/privacy-adapters', () => ({ initAppPrivacyAdapters: () => undefined }));

import {
  REMOVED,
  feedbackErasureHook,
  scrubFeedbackOf,
  scrubIdentifyingDetails,
} from '@/lib/app/feedback/erasure';
import {
  __resetErasureCleanupHooksForTests,
  getErasureCleanupHooks,
} from '@/lib/privacy/erasure-hooks';
import { __resetPrivacyAdaptersForTests } from '@/lib/privacy/adapters/registry';

type Row = Record<string, unknown>;

const ALICE = { id: 'u-alice', name: 'Alice Mercer', email: 'alice.mercer@example.com' };
const BOB = { id: 'u-bob', name: 'Bob Hale', email: 'bob@example.com' };

function fakeTx(reports: Row[], users: Row[]) {
  const matches = (row: Row, where: Row) =>
    Object.entries(where).every(([key, cond]) => row[key] === cond);
  return {
    feedbackReport: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        reports.filter((r) => matches(r, where))
      ),
      update: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const row = reports.find((r) => matches(r, where));
        if (!row) throw new Error('no such report');
        Object.assign(row, data);
        return row;
      }),
    },
    user: {
      findUnique: vi.fn(
        async ({ where }: { where: Row }) => users.find((u) => matches(u, where)) ?? null
      ),
    },
  } as unknown as Prisma.TransactionClient & {
    feedbackReport: { update: ReturnType<typeof vi.fn> };
  };
}

beforeEach(() => {
  __resetPrivacyAdaptersForTests();
});

describe('scrubIdentifyingDetails', () => {
  const subject = { name: ALICE.name, email: ALICE.email };

  it('removes the writer’s name, a surname after it, and their email address', async () => {
    const out = await scrubIdentifyingDetails(
      'I am Alice Mercer, head of marketing. Mercer is on every email: alice.mercer@example.com.',
      subject
    );

    expect(out).not.toMatch(/Alice|Mercer|alice\.mercer/i);
    expect(out).toContain(REMOVED);
    expect(out).toContain('head of marketing');
  });

  it('removes any email address or phone number, whoever’s it is', async () => {
    const out = await scrubIdentifyingDetails(
      'Ring our office on 020 7946 0958 or write to sales@harlowfinch.co.uk.',
      subject
    );

    expect(out).not.toContain('7946');
    expect(out).not.toContain('sales@harlowfinch.co.uk');
  });

  it('leaves text that names nobody unchanged', async () => {
    const text = 'The second recommendation misreads who our buyer is.';

    expect(await scrubIdentifyingDetails(text, subject)).toBe(text);
  });

  it('removes the email address when the writer has no name', async () => {
    const out = await scrubIdentifyingDetails('From alice.mercer@example.com', {
      name: null,
      email: ALICE.email,
    });

    expect(out).toBe(`From ${REMOVED}`);
  });
});

describe('scrubFeedbackOf', () => {
  it('scrubs the writer’s reports and leaves another writer’s alone', async () => {
    const reports: Row[] = [
      {
        id: 'a1',
        userId: ALICE.id,
        message: 'Alice Mercer here: the score is wrong.',
        summary: 'Alice Mercer thinks the score is too low.',
      },
      { id: 'a2', userId: ALICE.id, message: 'Please add slide decks.', summary: null },
      {
        id: 'b1',
        userId: BOB.id,
        message: 'Bob Hale here, also Alice Mercer’s colleague.',
        summary: null,
      },
    ];
    const tx = fakeTx(reports, [ALICE, BOB]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(reports[0].message).toBe(`${REMOVED} here: the score is wrong.`);
    expect(reports[0].summary).toBe(`${REMOVED} thinks the score is too low.`);
    // Nothing identifying in it: not rewritten at all.
    expect(reports[1]).toMatchObject({ message: 'Please add slide decks.', summary: null });
    expect(tx.feedbackReport.update).toHaveBeenCalledTimes(1);
    // Bob's report is not Alice's erasure's to touch, though it names her.
    expect(reports[2].message).toBe('Bob Hale here, also Alice Mercer’s colleague.');
  });

  it('does nothing for a writer with no reports', async () => {
    const tx = fakeTx([], [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(tx.feedbackReport.update).not.toHaveBeenCalled();
  });
});

describe('the erasure seam', () => {
  it('registers the feedback scrub, to run inside the erasure transaction', () => {
    __resetErasureCleanupHooksForTests();

    const hooks = getErasureCleanupHooks();

    expect(hooks.map((h) => h.name)).toEqual([feedbackErasureHook.name]);
    expect(hooks[0].scrubInTransaction).toBeTypeOf('function');
  });
});
