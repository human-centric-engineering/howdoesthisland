/**
 * App owner classification seam — which of your models are private to one
 * person inside an org.
 *
 * **Fork-owned scaffold** — Sunrise ships this empty and does NOT change it
 * after release, so your edits here merge cleanly on upgrade (the stable
 * contract is this file's `initAppOwnerClassification` export, not its body).
 * Treat it like the other `lib/app/*` seams.
 *
 * Core classifies its own models in `lib/db/owner-classification.ts`, and the
 * owner layer (`lib/db/owner-extension.ts`) refuses a narrowed caller's read of
 * another member's rows on the ones marked `enforced`. It cannot see your
 * models. Classify them here and they are read exactly as core's are — by the
 * owner layer, and by the coverage guard
 * (`tests/unit/lib/db/owner-classification.test.ts`), which fails naming any
 * model in your schema file that links to a user, or to a personal model, and
 * that no tier has classified.
 *
 * Auto-wired: `lib/db/owner-classification.ts` runs this once, lazily, before
 * its first read — in whichever runtime builds the Prisma client — so there is
 * no registration step to remember.
 *
 * Full guide: .context/auth/authorization.md "Owner classification"
 */

/**
 * Classify your tier's user-linked models.
 *
 * ```ts
 * import { registerAppOwnerClassification } from '@/lib/db/owner-classification';
 *
 * export function initAppOwnerClassification(): void {
 *   registerAppOwnerClassification({
 *     tier: 'app',
 *     models: {
 *       // A row is its owner's, and the data layer checks it.
 *       AppJournalEntry: { kind: 'personal', owner: { column: 'userId' }, enforced: true },
 *       // Private through its parent; the parent must be enforced first.
 *       AppJournalAttachment: {
 *         kind: 'personal',
 *         owner: { through: { field: 'entry', parent: 'AppJournalEntry' } },
 *         enforced: true,
 *       },
 *       // Read by a rule rather than one owner — a space's members, say. The
 *       // data layer narrows every read by it; see the guide's "A fork's read rule".
 *       AppSpaceNote: {
 *         kind: 'personal',
 *         owner: { reader: ({ userId }) => ({ space: { members: { some: { userId } } } }) },
 *         enforced: true,
 *       },
 *       // The user link records who did something, not whose the row is.
 *       AppInvoice: { kind: 'not-personal', because: 'Org billing record; userId is who raised it.' },
 *     },
 *   });
 * }
 * ```
 *
 * A framework tier registers with `tier: 'framework'`, from a function the
 * leaf's `initAppOwnerClassification()` calls — not from `initFramework()` at
 * boot, which runs in a different runtime from the one that reads this.
 *
 * Do not import the Prisma client (`@/lib/db`) from here: this runs while that
 * client is being built.
 */
import { registerAppOwnerClassification } from '@/lib/db/owner-classification';

export function initAppOwnerClassification(): void {
  registerAppOwnerClassification({
    tier: 'app',
    models: {
      WorkspaceInvitation: {
        kind: 'not-personal',
        because:
          'The workspace’s record of who it invited; its owners and admins manage it. `userId` is the invitee, who reads their own through a system-scope read filtered by their id.',
      },
      // t-22: the workspace's, read by every member; `createdByUserId` is who added or asked.
      Content: {
        kind: 'not-personal',
        because: 'A text the workspace assessed; `createdByUserId` is who added it.',
      },
      Assessment: {
        kind: 'not-personal',
        because: 'An assessment the workspace ran; `createdByUserId` is who asked for it.',
      },
      // t-32: any member may see and revoke a report's links.
      ReportShare: {
        kind: 'not-personal',
        because: 'A link to one of the workspace’s reports; `createdByUserId` is who made it.',
      },
      // t-37: the install's record of a framework version's calibration.
      CalibrationRun: {
        kind: 'not-personal',
        because:
          'A run of the calibration set against a framework version; `startedByUserId` is who started it.',
      },
      // t-57: the workspace's ledger, read by every member on /usage.
      CreditEntry: {
        kind: 'not-personal',
        because:
          'A change to the workspace’s CopyCredits; `actorUserId` is the admin who made it or the member who redeemed a code.',
      },
      // t-70: the workspace's, read and changed by every member.
      Project: {
        kind: 'not-personal',
        because:
          'A project the workspace keeps for a client or campaign; `createdByUserId` is who made it.',
      },
      // t-74: a project's link to a knowledge document, the workspace's.
      ProjectDocument: {
        kind: 'not-personal',
        because:
          "A project's link to one of the workspace's knowledge documents; `addedByUserId` is who added it.",
      },
      // t-59: install-level config, made and read by platform admins.
      ReviewCode: {
        kind: 'not-personal',
        because:
          'A free review code the platform made for a campaign; `createdByUserId` is the admin who made it.',
      },
      // t-60: a use of a code, credited to the workspace and on its ledger.
      ReviewCodeRedemption: {
        kind: 'not-personal',
        because:
          'A code redeemed into the workspace, as its `REDEEM` credit entry is; `userId` is the member who redeemed it.',
      },
      // t-81: a draft rewritten from one of the workspace's reviews, read by every member.
      Rewrite: {
        kind: 'not-personal',
        because:
          'A draft the editor rewrote from one of the workspace’s reviews; `createdByUserId` is who asked for it.',
      },
      // t-109: a fact the writer saved, read by every member and every review in reach.
      CoachingFact: {
        kind: 'not-personal',
        because:
          'A fact the workspace keeps for its reviews, about its own work or customers; `createdByUserId` is who saved it.',
      },
      // t-114: feedback is its writer's: every writer route scopes it by
      // `userId` (lib/app/feedback/reports.ts), and a platform admin, who is
      // not narrowed, reads them all.
      FeedbackReport: { kind: 'personal', owner: { column: 'userId' }, enforced: true },
      // t-87: a comparison of drafts, read by every member, as its reviews are.
      AssessmentSet: {
        kind: 'not-personal',
        because:
          'A comparison of drafts the workspace reviewed together; `createdByUserId` is who started it.',
      },
    },
  });
}
