/**
 * The app's org-export sources (t-9, t-22, t-32, t-37): a workspace's
 * invitations, content, assessments, judge runs, share links and calibration runs, read for the org being exported only.
 *
 * @see lib/app/org-export.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db/client', () => ({
  prisma: {
    workspaceInvitation: { findMany: vi.fn() },
    content: { findMany: vi.fn() },
    assessment: { findMany: vi.fn() },
    judgeRun: { findMany: vi.fn() },
    judgeReply: { findMany: vi.fn() },
    reportShare: { findMany: vi.fn() },
    calibrationRun: { findMany: vi.fn() },
    creditEntry: { findMany: vi.fn() },
    reviewCodeRedemption: { findMany: vi.fn() },
    rewrite: { findMany: vi.fn() },
    assessmentSet: { findMany: vi.fn() },
    assessmentSetMember: { findMany: vi.fn() },
    coachingFact: { findMany: vi.fn() },
    insightFact: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/client';
import { ownedBy } from '@/lib/privacy/org-sources';
import {
  getAppOrgSources,
  __resetAppOrgSourceRegistryForTests,
} from '@/lib/privacy/org-source-registry';

describe('initAppOrgSources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetAppOrgSourceRegistryForTests();
  });

  it('declares the workspace invitations, fetched for the exported org', async () => {
    const rows = [{ id: 'inv-1', orgId: 'org-1' }];
    vi.mocked(prisma.workspaceInvitation.findMany).mockResolvedValue(rows as never);

    const source = getAppOrgSources().find((s) => s.model === 'WorkspaceInvitation');
    expect(source).toMatchObject({ section: 'workspaceInvitations', disposition: 'export' });

    const fetched = await source?.fetch({ orgId: 'org-1' });

    expect(fetched).toEqual(rows);
    expect(prisma.workspaceInvitation.findMany).toHaveBeenCalledWith({
      where: ownedBy('org-1'),
      orderBy: { createdAt: 'asc' },
    });
  });

  it.each([
    ['Content', 'contents', () => prisma.content.findMany, {}],
    [
      'Assessment',
      'assessments',
      () => prisma.assessment.findMany,
      { omit: { leaseToken: true, leaseExpiresAt: true } },
    ],
    ['JudgeRun', 'judgeRuns', () => prisma.judgeRun.findMany, {}],
    ['JudgeReply', 'judgeReplies', () => prisma.judgeReply.findMany, {}],
    [
      'ReportShare',
      'reportShares',
      () => prisma.reportShare.findMany,
      { omit: { tokenHash: true } },
    ],
    ['CalibrationRun', 'calibrationRuns', () => prisma.calibrationRun.findMany, {}],
    ['CreditEntry', 'creditEntries', () => prisma.creditEntry.findMany, {}],
    ['CoachingFact', 'facts', () => prisma.coachingFact.findMany, {}],
    ['ReviewCodeRedemption', 'codeRedemptions', () => prisma.reviewCodeRedemption.findMany, {}],
    [
      'Rewrite',
      'rewrites',
      () => prisma.rewrite.findMany,
      { omit: { leaseExpiresAt: true, heldUsd: true, callStart: true } },
    ],
    [
      'AssessmentSet',
      'comparisons',
      () => prisma.assessmentSet.findMany,
      {
        omit: {
          verdictLeaseExpiresAt: true,
          verdictHeldUsd: true,
          verdictAttempts: true,
          verdictStartedAt: true,
        },
      },
    ],
  ] as const)('declares %s, fetched for the exported org', async (model, section, read, extra) => {
    const rows = [{ id: 'row-1', orgId: 'org-1' }];
    vi.mocked(read()).mockResolvedValue(rows as never);

    const source = getAppOrgSources().find((s) => s.model === model);
    expect(source).toMatchObject({ section, disposition: 'export' });

    expect(await source?.fetch({ orgId: 'org-1' })).toEqual(rows);
    expect(read()).toHaveBeenCalledWith({
      where: ownedBy('org-1'),
      ...extra,
      orderBy: { createdAt: 'asc' },
    });
  });

  it('declares the insight facts, fetched for the exported org oldest first (t-120)', async () => {
    const rows = [{ id: 'fact-1', orgId: 'org-1' }];
    vi.mocked(prisma.insightFact.findMany).mockResolvedValue(rows as never);

    const source = getAppOrgSources().find((s) => s.model === 'InsightFact');
    expect(source).toMatchObject({ section: 'insightFacts', disposition: 'export' });

    expect(await source?.fetch({ orgId: 'org-1' })).toEqual(rows);
    expect(prisma.insightFact.findMany).toHaveBeenCalledWith({
      where: ownedBy('org-1'),
      orderBy: { occurredAt: 'asc' },
    });
  });

  it('declares the comparisons’ drafts, fetched for the exported org set by set, in order', async () => {
    const rows = [{ id: 'member-1', orgId: 'org-1' }];
    vi.mocked(prisma.assessmentSetMember.findMany).mockResolvedValue(rows as never);

    const source = getAppOrgSources().find((s) => s.model === 'AssessmentSetMember');
    expect(source).toMatchObject({ section: 'comparisonDrafts', disposition: 'export' });

    expect(await source?.fetch({ orgId: 'org-1' })).toEqual(rows);
    expect(prisma.assessmentSetMember.findMany).toHaveBeenCalledWith({
      where: ownedBy('org-1'),
      orderBy: [{ setId: 'asc' }, { position: 'asc' }],
    });
  });
});
