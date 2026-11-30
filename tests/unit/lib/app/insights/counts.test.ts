/**
 * Tests: counting the actions that leave no row behind (t-121).
 *
 * The counter is one upsert per action, keyed by workspace, UTC day and
 * metric, carrying nothing but the key and the count, and it never throws.
 *
 * @see lib/app/insights/counts.ts
 */
import type { AssessmentStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ upsert: vi.fn(), warn: vi.fn() }));
const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'single' }));

vi.mock('@/lib/env', () => ({ env: mockEnv }));

vi.mock('@/lib/db/client', () => ({ prisma: { insightCount: { upsert: m.upsert } } }));
vi.mock('@/lib/logging', () => ({
  logger: { warn: m.warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { APIError, ErrorCodes } from '@/lib/api/errors';
import {
  countAction,
  countActionFor,
  countInstallAction,
  countingIntakeRefusal,
  dayOf,
  deletedMetric,
  DELETED_SOON_MS,
} from '@/lib/app/insights/counts';
import { IntakeError, IntakeErrorCodes } from '@/lib/app/intake/errors';
import { getTenantContext, runAsOrg, runAsSystem } from '@/lib/tenancy/context';

const NOW = new Date('2026-11-30T23:59:59.900Z');
const DAY = new Date('2026-11-30T00:00:00.000Z');

beforeEach(() => {
  m.upsert.mockReset();
  m.upsert.mockResolvedValue({});
  m.warn.mockReset();
  mockEnv.TENANCY_MODE = 'single';
});

describe('dayOf', () => {
  it('is the UTC day, whatever the hour', () => {
    expect(dayOf(NOW)).toEqual(DAY);
    expect(dayOf(new Date('2026-12-01T00:00:00.000Z'))).toEqual(
      new Date('2026-12-01T00:00:00.000Z')
    );
  });
});

describe('countAction', () => {
  it('adds one to the workspace’s metric for the day, and writes nothing else', async () => {
    await runAsOrg('org_a', () => countAction('REPORT_OPENED', NOW));

    expect(m.upsert).toHaveBeenCalledTimes(1);
    expect(m.upsert).toHaveBeenCalledWith({
      where: { orgId_day_metric: { orgId: 'org_a', day: DAY, metric: 'REPORT_OPENED' } },
      create: { orgId: 'org_a', day: DAY, metric: 'REPORT_OPENED', count: 1 },
      update: { count: { increment: 1 } },
    });
  });

  it('never throws: a failed write is logged and the caller carries on', async () => {
    m.upsert.mockRejectedValue(new Error('connection lost'));

    await expect(runAsOrg('org_a', () => countAction('REPORT_OPENED', NOW))).resolves.toBe(
      undefined
    );
    expect(m.warn).toHaveBeenCalledWith('Insight count not written', {
      metric: 'REPORT_OPENED',
      error: 'connection lost',
    });
  });

  it('counts nothing, and says so, with no workspace in context at multi', async () => {
    mockEnv.TENANCY_MODE = 'multi';
    await runAsSystem('test', () => countAction('REPORT_OPENED', NOW));
    expect(m.upsert).not.toHaveBeenCalled();
    expect(m.warn).toHaveBeenCalledWith('Insight count with no workspace in context; not counted', {
      metric: 'REPORT_OPENED',
    });
  });
});

describe('countInstallAction', () => {
  it('counts on the install org, from outside any workspace', async () => {
    expect(getTenantContext()).toBeNull();
    await countInstallAction('QUICK_SCAN_SIGNED_OUT', NOW);

    expect(m.upsert).toHaveBeenCalledWith({
      where: { orgId_day_metric: { orgId: 'install', day: DAY, metric: 'QUICK_SCAN_SIGNED_OUT' } },
      create: { orgId: 'install', day: DAY, metric: 'QUICK_SCAN_SIGNED_OUT', count: 1 },
      update: { count: { increment: 1 } },
    });
  });

  it('counts on the install org even inside a member’s workspace', async () => {
    await runAsOrg('org_a', () => countInstallAction('QUICK_SCAN_SIGNED_IN', NOW));
    expect(m.upsert.mock.calls[0]?.[0]).toMatchObject({ create: { orgId: 'install' } });
  });

  it('never throws', async () => {
    m.upsert.mockRejectedValue(new Error('down'));
    await expect(countInstallAction('QUICK_SCAN_SIGNED_IN', NOW)).resolves.toBe(undefined);
    expect(m.warn).toHaveBeenCalledWith('Insight count not written', {
      metric: 'QUICK_SCAN_SIGNED_IN',
      error: 'down',
    });
  });
});

describe('deletedMetric', () => {
  const finishedAgo = (ms: number, status: AssessmentStatus = 'COMPLETED') => ({
    status,
    completedAt: new Date(NOW.getTime() - ms),
  });

  it('is RUNNING for a review that has not ended, whatever its completedAt', () => {
    expect(deletedMetric({ status: 'RUNNING', completedAt: null }, false, NOW)).toBe(
      'REVIEW_DELETED_RUNNING'
    );
    expect(deletedMetric(finishedAgo(1000, 'RUNNING'), false, NOW)).toBe('REVIEW_DELETED_RUNNING');
  });

  it.each(['COMPLETED', 'PARTIAL'] as const)(
    'is SOON for a %s review up to and including the window, LATER past it',
    (status) => {
      expect(deletedMetric(finishedAgo(0, status), true, NOW)).toBe('REVIEW_DELETED_SOON');
      expect(deletedMetric(finishedAgo(DELETED_SOON_MS, status), true, NOW)).toBe(
        'REVIEW_DELETED_SOON'
      );
      expect(deletedMetric(finishedAgo(DELETED_SOON_MS + 1, status), true, NOW)).toBe(
        'REVIEW_DELETED_LATER'
      );
    }
  );

  it.each(['FAILED', 'CANCELLED'] as const)(
    'is LATER for a %s review deleted at once: it had no report to turn down',
    (status) => {
      expect(deletedMetric(finishedAgo(1000, status), true, NOW)).toBe('REVIEW_DELETED_LATER');
    }
  );

  it('is LATER for an ended review with no completedAt: nothing says it was soon', () => {
    expect(deletedMetric({ status: 'COMPLETED', completedAt: null }, true, NOW)).toBe(
      'REVIEW_DELETED_LATER'
    );
  });
});

describe('countActionFor', () => {
  it('counts on the org it is given, whatever the context says', async () => {
    await runAsOrg('org_a', () => countActionFor('org_b', 'REVIEW_REFUSED_CREDITS', NOW));
    expect(m.upsert.mock.calls[0]?.[0]).toMatchObject({
      create: { orgId: 'org_b', metric: 'REVIEW_REFUSED_CREDITS', count: 1 },
    });
  });

  it('never throws', async () => {
    m.upsert.mockRejectedValue(new Error('down'));
    await expect(countActionFor('org_b', 'REVIEW_REFUSED_CREDITS', NOW)).resolves.toBe(undefined);
  });
});

describe('countingIntakeRefusal', () => {
  it('passes the read’s value through and counts nothing', async () => {
    await expect(runAsOrg('org_a', () => countingIntakeRefusal(async () => 42))).resolves.toBe(42);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['an intake refusal', new IntakeError(IntakeErrorCodes.NO_TEXT, 'No text.')],
    ['an upload refused as too large', new APIError('Too large', ErrorCodes.FILE_TOO_LARGE, 413)],
  ])('counts %s, and throws it unchanged', async (_label, refusal) => {
    const thrown = runAsOrg('org_a', () =>
      countingIntakeRefusal(async () => {
        throw refusal;
      })
    );
    await expect(thrown).rejects.toBe(refusal);
    expect(m.upsert.mock.calls[0]?.[0]).toMatchObject({
      create: { orgId: 'org_a', metric: 'INTAKE_REFUSED', count: 1 },
    });
  });

  it('throws the refusal unchanged when the count fails', async () => {
    m.upsert.mockRejectedValue(new Error('down'));
    const refusal = new IntakeError(IntakeErrorCodes.FETCH_FAILED, 'Unreachable.');
    await expect(
      runAsOrg('org_a', () =>
        countingIntakeRefusal(async () => {
          throw refusal;
        })
      )
    ).rejects.toBe(refusal);
  });

  it('counts nothing for any other failure', async () => {
    const other = new APIError('Bad', ErrorCodes.VALIDATION_ERROR, 400);
    await expect(
      runAsOrg('org_a', () =>
        countingIntakeRefusal(async () => {
          throw other;
        })
      )
    ).rejects.toBe(other);
    await expect(
      runAsOrg('org_a', () =>
        countingIntakeRefusal(async () => {
          throw new Error('boom');
        })
      )
    ).rejects.toThrow('boom');
    expect(m.upsert).not.toHaveBeenCalled();
  });
});
