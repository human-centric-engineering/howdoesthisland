/**
 * Which `lib/app/` entries are THIS fork's own modules, not seams.
 *
 * **Fork-owned scaffold** — Sunrise ships an empty array and does NOT change
 * this file after release, so your edits here merge cleanly on upgrade (the
 * stable contract is this file's exports, not their values).
 *
 * Auto-wired: read by `tests/helpers/app-scaffolds.ts` (`unlistedSeams()`), which
 * subtracts it for the three guards that treat every `lib/app/` entry as a
 * public seam: the VERSIONING.md Covered list, CUSTOMIZATION.md §4's "Edit this
 * file" table, and the `SEAM_DEFAULTS` rows in `tests/unit/lib/app/defaults.test.ts`.
 *
 * ## Why this exists
 *
 * Those guards assume every entry in `lib/app/` is a starter file a fork fills,
 * so each one is owed a row in Sunrise's own documents. Upstream that is right:
 * everything Sunrise ships there is a seam. A leaf fork that keeps its own
 * modules there too (`lib/app/questionnaire/`, `lib/app/pricing.ts`) has no
 * file of its own in which to say "these are mine, not seams", so it carries a
 * row per module in three Sunrise-owned files, and conflicts on most syncs. This
 * file is that declaration.
 *
 * ## Who should declare
 *
 * **A leaf fork**: nobody forks it, so its modules are not anyone's public
 * surface. **A fork others build on** (a framework layer such as Daybreak)
 * should not: its `lib/app/` modules ARE the public surface of the forks below
 * it, and the rows in VERSIONING.md are how they learn about a breaking change.
 *
 * Boundary-clean: no imports at all, so this stays within the `lib/app/**`
 * framework-agnostic boundary.
 *
 * Full guide: CUSTOMIZATION.md §4 · .context/architecture/fork-init-seams.md
 */

/**
 * This fork's own modules under `lib/app/`, named as the guards name entries:
 * `lib/app/<file>` for a file, `lib/app/<dir>/` (trailing slash) for a
 * directory.
 *
 * Sunrise core ships `[]` — everything it puts in `lib/app/` is a seam.
 *
 * An entry is refused, not ignored, when it is not on disk, is not in that
 * form, is this file, is already not a seam, or still has a row in
 * VERSIONING.md, the CUSTOMIZATION.md §4 table, `SEAM_DEFAULTS` or
 * `UNASSERTED_SEAMS`. Every
 * Sunrise seam has those rows, so naming one is refused; a module of your own
 * is accepted once you delete the rows you added for it before this file
 * existed. So a typo fails loudly instead of silently exempting nothing.
 *
 * @example A leaf fork with two modules of its own
 * ```ts
 * export const appOwnModules: readonly string[] = [
 *   'lib/app/questionnaire/',
 *   'lib/app/pricing.ts',
 * ];
 * ```
 */
export const appOwnModules: readonly string[] = [
  // What every new workspace is given, team workspaces and invitations (t-7, t-8).
  'lib/app/workspaces/',
  // The framework store: tables, definitions, import and publish (t-10).
  'lib/app/frameworks/',
  // Turning uploaded files into text for an assessment (t-15).
  'lib/app/intake/',
  // The judge and editor platform agents (t-17).
  'lib/app/judges/',
  // Assessments as a durable job: enqueue, run, recovery (t-22).
  'lib/app/assessments/',
  // The route registry: the contract of every app route (t-23).
  'lib/app/api/',
  // The workspace's retention window and the purge that applies it (t-26).
  'lib/app/retention/',
  // The report: what it reads from the API and how it is laid out (t-29).
  'lib/app/reports/',
  // The calibration set's schema, and later its runner (t-36).
  'lib/app/calibration/',
  // A workspace's usage this month against its budget (t-48).
  'lib/app/usage/',
  // A workspace's CopyCredits ledger, the rate, and the admin grant (t-57).
  'lib/app/credits/',
  // The quick-scan switch, and who may run the quick scan (t-61).
  'lib/app/quick-scan/',
  // The model explained in human terms for the public pages, and its sources (t-63).
  'lib/app/explainer/',
  // The worked example: one email through a review, checked by the engine (t-69).
  'lib/app/example/',
  // A workspace's projects: the brief, the defaults its reviews take (t-70).
  'lib/app/projects/',
  // Rewrites: a draft the editor writes from a finished review (t-81).
  'lib/app/rewrites/',
  // Comparisons: 2–5 drafts reviewed the same way and read together (t-87).
  'lib/app/comparisons/',
  // HowDoesThisLand as MCP tools: the capabilities and what they answer (t-92).
  'lib/app/mcp/',
  // A workspace's webhooks and the finished events they are sent (t-99).
  'lib/app/events/',
  // Batches: many texts or pages reviewed the same way in one call (t-101).
  'lib/app/batches/',
  // Coaching: a review's gaps as questions for the writer (t-108).
  'lib/app/coaching/',
  // Feedback a writer sends the team, and its erasure scrub (t-114).
  'lib/app/feedback/',
  // What finished rows leave for the Insights page (t-120).
  'lib/app/insights/',
];
