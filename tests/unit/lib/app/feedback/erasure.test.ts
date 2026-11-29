/**
 * Tests: what erasing a writer does to their feedback (t-114).
 *
 * Real: the privacy registry and core's detectors (rules and known values),
 * which do the finding. Replaced: the erasure transaction, by a small fake of
 * `feedbackReport` and `user` that honours `where`, holding two writers'
 * reports so a scrub that reached past its writer would show.
 *
 * The seam's registration is tested in tests/unit/lib/app/erasure.test.ts.
 *
 * @see lib/app/feedback/erasure.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

vi.mock('@/lib/app/privacy-adapters', () => ({ initAppPrivacyAdapters: () => undefined }));

import { REMOVED, scrubFeedbackOf, scrubIdentifyingDetails } from '@/lib/app/feedback/erasure';
import { __resetPrivacyAdaptersForTests } from '@/lib/privacy/adapters/registry';

type Row = Record<string, unknown>;

const ALICE = { id: 'u-alice', name: 'Alice Mercer', email: 'alice.mercer@example.com' };
const BOB = { id: 'u-bob', name: 'Bob Hale', email: 'bob@example.com' };

function fakeTx(reports: Row[], users: Row[]) {
  const matches = (row: Row, where: Row) =>
    Object.entries(where).every(([key, cond]) => row[key] === cond);
  return {
    $queryRaw: vi.fn(async () => []),
    feedbackReport: {
      // As the database answers: a column a row leaves out is null.
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        reports
          .filter((r) => matches(r, where))
          .map((r) => ({ statusNote: null, calibrationNote: null, ...r }))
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

  it('removes a phone number that another, more specific match overlaps', async () => {
    const out = await scrubIdentifyingDetails('UTR / phone 0123456789', subject);

    expect(out).not.toContain('0123456789');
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
        statusNote: null,
      },
      {
        id: 'a2',
        userId: ALICE.id,
        message: 'Please add slide decks.',
        summary: null,
        statusNote: null,
      },
      {
        id: 'b1',
        userId: BOB.id,
        message: 'Bob Hale here, also Alice Mercer’s colleague.',
        summary: null,
        statusNote: null,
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

  it('withdraws the review access the writer gave, though nothing in it needed scrubbing', async () => {
    const reports: Row[] = [
      {
        id: 'a1',
        userId: ALICE.id,
        message: 'The score is wrong.',
        summary: null,
        statusNote: null,
        contextAccess: true,
      },
    ];
    const tx = fakeTx(reports, [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(reports[0]).toMatchObject({ message: 'The score is wrong.', contextAccess: false });
    expect(reports[0].contextAccessChangedAt).toBeInstanceOf(Date);
  });

  it('scrubs the team’s note on a report, which may name the writer too (t-117)', async () => {
    const reports: Row[] = [
      {
        id: 'a1',
        userId: ALICE.id,
        message: 'The score is wrong.',
        summary: null,
        statusNote: 'Replied to Alice Mercer at alice.mercer@example.com; judges retuned.',
      },
    ];
    const tx = fakeTx(reports, [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(reports[0]).toMatchObject({
      message: 'The score is wrong.',
      statusNote: `Replied to ${REMOVED} at ${REMOVED}; judges retuned.`,
    });
  });

  it('scrubs the team’s calibration note and keeps the mark, which then reads as no longer shared (t-119)', async () => {
    const reports: Row[] = [
      {
        id: 'a1',
        userId: ALICE.id,
        message: 'The score is wrong.',
        summary: null,
        contextAccess: true,
        calibrationCandidate: true,
        calibrationNote: 'Alice Mercer is right: ethos should be mid. Call 020 7946 0958.',
      },
    ];
    const tx = fakeTx(reports, [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(reports[0]).toMatchObject({
      calibrationCandidate: true,
      calibrationNote: `${REMOVED} is right: ethos should be mid. Call ${REMOVED}.`,
      contextAccess: false,
    });
  });

  it('locks the writer’s reports before reading them, so the inbox’s versioned save is ordered against it', async () => {
    const reports: Row[] = [
      { id: 'a1', userId: ALICE.id, message: 'Hi.', summary: null, statusNote: null },
    ];
    const tx = fakeTx(reports, [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    const lock = vi.mocked(tx.$queryRaw);
    expect(lock).toHaveBeenCalledTimes(1);
    const [sql, userId] = lock.mock.calls[0] ?? [];
    expect((sql as unknown as TemplateStringsArray).join('?')).toMatch(
      /FROM app_feedback_report WHERE "userId" = \? FOR NO KEY UPDATE/
    );
    expect(userId).toBe(ALICE.id);
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(tx.feedbackReport.findMany).mock.invocationCallOrder[0] ?? 0
    );
  });

  it('does nothing for a writer with no reports', async () => {
    const tx = fakeTx([], [ALICE]);

    await scrubFeedbackOf(tx, ALICE.id, ALICE.email);

    expect(tx.feedbackReport.update).not.toHaveBeenCalled();
  });
});
