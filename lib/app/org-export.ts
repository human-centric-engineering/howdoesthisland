/**
 * App org-data export sources (§109 t-737).
 *
 * **Fork-owned scaffold** — Sunrise ships this empty and does NOT change it
 * after release, so your edits here merge cleanly on upgrade (the stable
 * contract is this file's export, not its body).
 *
 * Auto-wired: `lib/privacy/org-source-registry.ts` calls this once, lazily,
 * before its first read, through the shared fork init gate. Both
 * `exportOrgData()` (`lib/privacy/export-org.ts`) and the org-manifest
 * coverage test read that registry, so a source registered here lands in the
 * org export and counts as declared with no core edit.
 *
 * Declare every model in your tier that carries an `orgId` column — as a
 * source the org receives, or as an exclusion with the reason the org is shown
 * instead. `tests/unit/lib/privacy/org-sources.test.ts` scans every schema
 * file, yours included, and fails naming any `orgId` model nobody declared:
 *
 *   import { prisma } from '@/lib/db/client';
 *   import { ownedBy } from '@/lib/privacy/org-sources';
 *   import { registerAppOrgSources } from '@/lib/privacy/org-source-registry';
 *
 *   export function initAppOrgSources(): void {
 *     registerAppOrgSources({
 *       tier: 'app',
 *       sources: [
 *         {
 *           model: 'AppContract',
 *           section: 'contracts',
 *           disposition: 'export',
 *           description: 'Contracts the organisation holds with its clients.',
 *           // Prisma `omit` for a secret column, never `select`: a column
 *           // added tomorrow is then exported by default.
 *           fetch: ({ orgId }) =>
 *             prisma.appContract.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
 *         },
 *       ],
 *       excluded: [
 *         { model: 'AppContractIndex', reason: 'Search index rebuilt from contracts the export already carries.' },
 *       ],
 *     });
 *   }
 *
 * Read before writing one:
 *
 *  - **Your rows land under the bundle's `app` key**, by `section`, with a
 *    summary in `meta.app`. They never share a namespace with core's sections,
 *    so a section core adds in a later release cannot overwrite yours.
 *  - **`fetch` runs as the org being exported** (`runAsOrg`), one source at a
 *    time, after core's. Row isolation applies if your table has the
 *    `org_isolation` policy — but filter by the org yourself as well: the
 *    policy is enforced only at `TENANCY_MODE=multi`. Use `ownedBy(orgId)` from
 *    `@/lib/privacy/org-sources`, as core does: at `single` it also returns the
 *    install org's rows whose `orgId` is `NULL` (written under `runAsSystem`,
 *    which stamps nothing), which `where: { orgId }` would leave out.
 *  - **`fetch` must resolve to an array.** Return `[]` when the org has no
 *    rows. Anything else fails the whole export, because a bundle short by a
 *    section reads exactly like a complete answer.
 *  - **A throw anywhere fails the export.** In `fetch`, because a partial
 *    export is worse than none. In this function, because your declarations
 *    are then unknown: the registry rolls back what you registered, logs, and
 *    `exportOrgData()` refuses every org until it is fixed. A row the registry
 *    rejects (a short description, a clashing section) is dropped and logged,
 *    and unless another declaration still covers that model the export refuses
 *    the same way — a dropped source is a missing table.
 *  - **`disposition` is your label, not something core enforces.** Core's
 *    `attribution` sources return id + label + date only, because core owns
 *    their `fetch`. Here you own it, so `attribution` means what your `fetch`
 *    returns.
 *  - **Your org table must cascade from `Org`** — `onDelete: Cascade` on the
 *    relation, or `SetNull` for a record that must outlive the org (the
 *    `AiCostLog` billing precedent). Org erasure deletes the `Org` row and lets
 *    the database cascade; it does not walk this registry. Without the relation
 *    your rows outlive the org's erasure; with the default `Restrict`, erasure
 *    fails. The coverage test checks every `orgId` model for one of the two.
 *  - **Register synchronously.** This function must not be `async`.
 *
 * A framework tier registers with `tier: 'framework'`, from a function this
 * one calls — not from `initFramework()` at boot, which a registry reset loses.
 *
 * Empty = today's export, byte-for-byte: no `app` key and no `meta.app`.
 *
 * Full guide: .context/privacy/org-export.md (Fork tables)
 */
import { prisma } from '@/lib/db/client';
import { ownedBy } from '@/lib/privacy/org-sources';
import { registerAppOrgSources } from '@/lib/privacy/org-source-registry';

export function initAppOrgSources(): void {
  registerAppOrgSources({
    tier: 'app',
    sources: [
      {
        model: 'WorkspaceInvitation',
        section: 'workspaceInvitations',
        disposition: 'export',
        description:
          'Invitations the workspace sent to people who already had an account, and how each was answered.',
        fetch: ({ orgId }) =>
          prisma.workspaceInvitation.findMany({
            where: ownedBy(orgId),
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'Content',
        section: 'contents',
        disposition: 'export',
        description: 'Texts added to the workspace to be assessed, with where each came from.',
        fetch: ({ orgId }) =>
          prisma.content.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'Assessment',
        section: 'assessments',
        disposition: 'export',
        description:
          'Assessments run in the workspace, with their scores and results, and what their project gave the AI reviewers.',
        fetch: ({ orgId }) =>
          prisma.assessment.findMany({
            where: ownedBy(orgId),
            // The lease is the job's bookkeeping.
            omit: { leaseToken: true, leaseExpiresAt: true },
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'JudgeRun',
        section: 'judgeRuns',
        disposition: 'export',
        description: 'Each judge’s part of an assessment: its model, cost and any failure.',
        fetch: ({ orgId }) =>
          prisma.judgeRun.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'JudgeReply',
        section: 'judgeReplies',
        disposition: 'export',
        description:
          'Each judge’s reply, until the workspace’s reply window (30 days unless set) deletes it.',
        fetch: ({ orgId }) =>
          prisma.judgeReply.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'ReportShare',
        section: 'reportShares',
        disposition: 'export',
        description:
          'Links made to share a report, with when each expires, whether it was revoked and how often it was opened.',
        fetch: ({ orgId }) =>
          prisma.reportShare.findMany({
            where: ownedBy(orgId),
            // The token's hash verifies a live link; an export must not carry it.
            omit: { tokenHash: true },
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'CalibrationRun',
        section: 'calibrationRuns',
        disposition: 'export',
        description:
          'Calibration runs of a framework version, with each case scored and how often the judges agreed (the install workspace only).',
        fetch: ({ orgId }) =>
          prisma.calibrationRun.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'Project',
        section: 'projects',
        disposition: 'export',
        description:
          'The workspace’s projects: each one’s name, brief, the defaults its reviews take, its weighting, and whether it is archived.',
        fetch: ({ orgId }) =>
          prisma.project.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'ProjectDocument',
        section: 'projectDocuments',
        disposition: 'export',
        description:
          'Which context documents each project holds: the name it shows each by, the file or page it came from, and who added it. The documents’ text is in the knowledge base’s own section.',
        fetch: ({ orgId }) =>
          prisma.projectDocument.findMany({
            where: ownedBy(orgId),
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'CreditEntry',
        section: 'creditEntries',
        disposition: 'export',
        description:
          'Every change to the workspace’s CopyCredits: grants, adjustments, codes redeemed and reviews charged.',
        fetch: ({ orgId }) =>
          prisma.creditEntry.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'ReviewCodeRedemption',
        section: 'codeRedemptions',
        disposition: 'export',
        description:
          'Free review codes redeemed into the workspace: when, by whom, and the credits each gave.',
        fetch: ({ orgId }) =>
          prisma.reviewCodeRedemption.findMany({
            where: ownedBy(orgId),
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'Rewrite',
        section: 'rewrites',
        disposition: 'export',
        description:
          'Drafts the editor rewrote from the workspace’s reviews: the draft, its focus and what it cost.',
        fetch: ({ orgId }) =>
          prisma.rewrite.findMany({
            where: ownedBy(orgId),
            // The lease, the budget hold and what its call is priced from are the
            // call's bookkeeping.
            omit: { leaseExpiresAt: true, heldUsd: true, callStart: true },
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'CoachingFact',
        section: 'facts',
        disposition: 'export',
        description:
          'Facts saved while being coached (t-109): each statement, its reach, the project and review it came from, and who saved it. They may be about people outside the workspace.',
        fetch: ({ orgId }) =>
          prisma.coachingFact.findMany({ where: ownedBy(orgId), orderBy: { createdAt: 'asc' } }),
      },
      {
        model: 'AssessmentSet',
        section: 'comparisons',
        disposition: 'export',
        description:
          'Comparisons of drafts and batches of reviews (`kind`): who they were for, the project, the AI reviewers, when, and for a comparison the editor’s verdict on which lands better.',
        fetch: ({ orgId }) =>
          prisma.assessmentSet.findMany({
            where: ownedBy(orgId),
            // The verdict call's bookkeeping (t-88), as the subject export leaves it out.
            omit: {
              verdictLeaseExpiresAt: true,
              verdictHeldUsd: true,
              verdictAttempts: true,
              verdictStartedAt: true,
            },
            orderBy: { createdAt: 'asc' },
          }),
      },
      {
        model: 'AssessmentSetMember',
        section: 'comparisonDrafts',
        disposition: 'export',
        description:
          'Each draft’s place in a comparison, or item’s in a batch: its label and its review, or none once that review was deleted or purged.',
        fetch: ({ orgId }) =>
          prisma.assessmentSetMember.findMany({
            where: ownedBy(orgId),
            orderBy: [{ setId: 'asc' }, { position: 'asc' }],
          }),
      },
      {
        model: 'InsightFact',
        section: 'insightFacts',
        disposition: 'export',
        description:
          'What each finished review, rewrite, comparison, batch and share left for the platform’s usage figures (t-120): its kind, when, how it was asked for, its scores and model version. No copy and no person; kept after the review itself is deleted or purged.',
        fetch: ({ orgId }) =>
          prisma.insightFact.findMany({ where: ownedBy(orgId), orderBy: { occurredAt: 'asc' } }),
      },
      {
        model: 'InsightCount',
        section: 'insightCounts',
        disposition: 'export',
        description:
          'How many times each action that leaves no row happened in the workspace on each day, for the platform’s usage figures (t-121): files refused, requests refused for credits or budget, reviews deleted, reviews kept nowhere, reports opened, PDFs downloaded. A metric and a count, with no person. The install’s own export also holds the quick scans (`QUICK_SCAN_*`), counted across the whole service because a scan has no workspace.',
        fetch: ({ orgId }) =>
          prisma.insightCount.findMany({
            where: ownedBy(orgId),
            orderBy: [{ day: 'asc' }, { metric: 'asc' }],
          }),
      },
    ],
    excluded: [
      {
        model: 'AssessmentPlace',
        reason:
          'A lease held for a few seconds while a review kept nowhere runs, deleted when it ends: bookkeeping that records nothing about the workspace.',
      },
      {
        model: 'BudgetHold',
        reason:
          'A lease on part of the monthly budget a review request holds until its review is stored or its run ends, deleted then: bookkeeping that records nothing about the workspace.',
      },
    ],
  });
}
