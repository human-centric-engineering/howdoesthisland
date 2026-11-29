/**
 * Tests: a feedback scrub whose detectors fail rolls the erasure back
 * (t-114).
 *
 * A scrub that went ahead without its detectors would keep the writer's name
 * on a report nobody can link to them any more. So a failure throws, which
 * `eraseUser()` turns into a rollback for the maintenance tick to retry.
 * Replaced: the privacy runner, to report a failed detector; the rest of the
 * scrub is real.
 *
 * @see lib/app/feedback/erasure.ts
 */
import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

vi.mock('@/lib/privacy/adapters/run', () => ({
  runPrivacyDetectors: vi.fn(async () => ({
    spans: [],
    failures: [{ adapterId: 'core.known-values', required: true, reason: 'timeout' }],
  })),
}));

import { feedbackErasureHook } from '@/lib/app/feedback/erasure';

describe('the feedback erasure hook', () => {
  it('throws, writing nothing, when a detector fails', async () => {
    const update = vi.fn();
    const tx = {
      $queryRaw: vi.fn(async () => []),
      feedbackReport: {
        findMany: vi.fn(async () => [{ id: 'a1', message: 'Alice Mercer here.', summary: null }]),
        update,
      },
      user: { findUnique: vi.fn(async () => ({ name: 'Alice Mercer' })) },
    } as unknown as Prisma.TransactionClient;

    await expect(
      feedbackErasureHook.scrubInTransaction?.({
        tx,
        userId: 'u-alice',
        email: 'alice@example.com',
        emailVerified: true,
      })
    ).rejects.toThrow(/core\.known-values: timeout/);
    expect(update).not.toHaveBeenCalled();
  });
});
