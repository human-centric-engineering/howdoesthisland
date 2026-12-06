/**
 * App declarations for the CI and test gates.
 *
 * **Fork-owned scaffold** — Sunrise ships both lists empty and does NOT change
 * this file after release, so your edits here merge cleanly on upgrade (the
 * stable contract is this file's exports, not their values).
 *
 * Auto-wired in three places: `vitest.config.ts` spreads
 * {@link appCoverageExclusions} into `coverage.exclude`;
 * `scripts/ci/scoped-tests.ts` spreads {@link appAlwaysRunTests} into
 * `ALWAYS_RUN_TESTS`, which `npm run test:changed` and `/pre-pr` union into
 * every scoped run; and `lib/orchestration/access/ownerless-surfaces.ts`
 * spreads {@link appOwnerlessSurfaceExceptions} into the roster of files
 * allowed to read an ownerless-capable model outside the access helpers.
 *
 * ## Why this exists
 *
 * All three platform lists are *core* registries with core guards over them,
 * and none had anywhere for a fork to put its own entry. A fork that added one
 * `tsx` CLI script and one whole-tree test had to edit three Sunrise-owned
 * files it had never touched (#759) — `vitest.config.ts`,
 * `scripts/ci/missing-tests.ts` and `scripts/ci/scoped-tests.ts` — to declare
 * artefacts that were entirely its own. Each is a cheap "keep mine" on merge,
 * but it is a conflict on three files that had none, and every fork with a
 * script of its own meets it.
 *
 * Declaring here keeps the core lists — and the guards that hold them
 * accurate — exactly as they are for core entries, while your entries stay
 * yours.
 *
 * Boundary-clean: no imports at all, so this stays within the `lib/app/**`
 * framework-agnostic boundary and can be read by a vite config, a `tsx` script
 * and a test alike.
 *
 * Full guide: CUSTOMIZATION.md §4 · .context/testing/scoped-runs.md ·
 * .context/auth/authorization.md (the ownerless-surface roster)
 */

/** One path the coverage reporter should not have an opinion about. */
export interface AppCoverageExclusion {
  /**
   * The pattern, exactly as vitest's `coverage.exclude` takes it (picomatch).
   *
   * Note that `coverage.exclude` does NOT honour `!`-negated entries, so a
   * re-include has to be expressed inside the pattern — the extglob
   * `scripts/smoke/!(*-assertions).ts` upstream is the worked example.
   */
  pattern: string;
  /**
   * Why coverage cannot see it — concrete, in the terms the next person needs.
   *
   * "Structurally 0%" is not a reason on its own; *"a standalone `tsx` entry
   * point nothing imports, so vitest never executes it"* is. A required field
   * rather than a comment, so the decision travels with the entry instead of
   * living in a diff.
   */
  reason: string;
}

/**
 * Coverage exclusions this fork adds to Sunrise's own.
 *
 * The case this is for: a **standalone CLI entry point** — `main()` at module
 * scope, `process.exit()`, nothing importing it. It is absent from a full
 * coverage run altogether and only materialises at 0% when a scoped run forces
 * it in, i.e. the first time anyone edits it, where the per-file 80% floor then
 * fails on a file no test could ever have covered.
 *
 * **Exclude the file, not the directory it sits in.** Naming the wrapper is
 * almost always right: one CLI entry point, one line, and everything beside it
 * stays gated whatever it is called.
 *
 * **The directory form has one carve-out and it is spelled, not implied.**
 * `scripts/smoke/!(*-assertions).ts` excludes the whole directory *except*
 * files named `*-assertions.ts`, which is upstream's convention for the pure
 * logic a harness extracts to be testable. It spares that and nothing else — a
 * sibling called `lib.ts`, `helpers.ts` or anything else is excluded along with
 * the wrapper, tests or no tests. So reach for it only if your extracted half
 * follows that naming; otherwise the pattern silently un-gates the code you
 * separated out in order to test it, which is the opposite of what extracting
 * it was for. (Coverage `exclude` honours no `!`-negated ENTRY, which is why
 * the carve-out has to live inside the pattern.)
 *
 * **What an entry here does NOT do.** `/pre-pr` step 4f
 * (`npm run check:missing-tests`) still asks whether an excluded file should
 * have a test, exactly as it does for every core exclusion. That check reports
 * and never gates, so the answer is given in review rather than silenced here.
 *
 * @example
 * ```ts
 * export const appCoverageExclusions: AppCoverageExclusion[] = [
 *   {
 *     // The wrapper by name. `scripts/boundary/!(*-assertions).ts` would have
 *     // taken `lib.ts` with it — the tested half — because that split is
 *     // `check.ts`/`lib.ts`, not the `*-assertions.ts` naming the carve-out
 *     // keys on.
 *     pattern: 'scripts/boundary/check.ts',
 *     reason:
 *       'a tsx CLI run by `npm run framework:boundary` in the lint job — ' +
 *       'filesystem and ESLint I/O that nothing imports. Its pure logic lives ' +
 *       'in scripts/boundary/lib.ts, which stays gated and has its own tests.',
 *   },
 * ];
 * ```
 */
export const appCoverageExclusions: AppCoverageExclusion[] = [
  {
    // HowDoesThisLand (t-7, t-91). By name, so a sibling module in scripts/app/
    // stays gated.
    pattern: 'scripts/app/smoke-signup-workspace.ts',
    reason:
      'a tsx smoke run by hand against the real dev database, as ' +
      'scripts/smoke/** is: real signups, real Postgres, nothing imports it. ' +
      'The logic it drives lives in lib/app/workspaces/ and lib/app/org-created.ts, ' +
      'which stay gated and have their own tests.',
  },
  {
    // HowDoesThisLand (t-10), by name like the one above.
    pattern: 'scripts/app/smoke-framework-store.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: real Prisma, ' +
      'real tenancy, nothing imports it. The store it drives is ' +
      'lib/app/frameworks/, which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-58), by name like the ones above.
    pattern: 'scripts/app/smoke-credit-charge.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: concurrent ' +
      'transactions racing one charge, which the in-memory fake cannot race. ' +
      'Nothing imports it. The charge it drives is lib/app/credits/charge.ts, ' +
      'which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-81, t-85), by name like the ones above.
    pattern: 'scripts/app/smoke-rewrite-charge.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: the budget ' +
      'check’s advisory lock, the JSON-path filter on cost rows, recovery and ' +
      'its charge in one transaction, as the restricted app role. Nothing ' +
      'imports it. What it drives is lib/app/rewrites/ and ' +
      'lib/app/usage/budget.ts, which stay gated and have their own tests.',
  },
  {
    // HowDoesThisLand (t-101), by name like the ones above.
    pattern: 'scripts/app/smoke-batch.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: a page stored ' +
      'with no text under its CHECK constraint, its run writing the text, and ' +
      'the real claim starting more items than places in turn. Nothing ' +
      'imports it. What it drives is lib/app/batches/ and ' +
      'lib/app/assessments/run.ts, which stay gated and have their own tests.',
  },
  {
    // HowDoesThisLand (t-60, missed then; found at t-133), by name like the
    // ones above.
    pattern: 'scripts/app/smoke-redeem-codes.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: many ' +
      'redemptions of one code racing its unique indexes, which the ' +
      'one-transaction-at-a-time fake cannot race, as the restricted app ' +
      'role. Nothing imports it. What it drives is lib/app/credits/codes/, ' +
      'which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-114), by name like the ones above.
    pattern: 'scripts/app/smoke-feedback-erasure.ts',
    reason:
      'a tsx smoke run by hand against the real dev database: core erasure ' +
      'running the app hook in its transaction, and the hand-written SET NULL ' +
      'FKs keeping a report past its writer and workspace, as the restricted ' +
      'app role. Nothing imports it. What it drives is lib/app/feedback/, ' +
      'which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-92), by name like the ones above.
    pattern: 'scripts/app/smoke-mcp-tools.ts',
    reason:
      'a tsx smoke run by hand against a running dev server and the real dev ' +
      'database: a workspace key through POST /api/v1/mcp, the tool list, the ' +
      'quick scan and a review read back, under row-level security. Nothing ' +
      'imports it. What it drives is lib/app/mcp/, which stays gated and has ' +
      'its own tests.',
  },
  {
    // HowDoesThisLand (t-19), by name like the ones above.
    pattern: 'scripts/app/smoke-judge.ts',
    reason:
      'a tsx smoke run by hand against real OpenAI and the dev database: one ' +
      'billed judge call, nothing imports it. The runtime it drives is ' +
      'lib/app/judges/run-judge.ts, which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-10): the import and publish commands' entry points.
    pattern: 'scripts/app/frameworks/*.ts',
    reason:
      'thin entry points that wire lib/app/frameworks/cli.ts to the file ' +
      'system, the database and process.exit, run by hand. The commands ' +
      'themselves are in cli.ts, which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-12), by name: canonical.ts, corpus.ts and
    // synthetic.ts beside it stay gated.
    pattern: 'scripts/app/baseline/record.ts',
    reason:
      'a tsx entry point run by hand to re-record the engine baseline: it ' +
      'copies prototype/ to a temp directory, imports it from there and writes ' +
      'tests/fixtures/app/engine-baseline/. Nothing imports it. Its logic is ' +
      'in the three modules beside it, which have their own tests.',
  },
  {
    // HowDoesThisLand (t-37), by name like the ones above.
    pattern: 'scripts/app/calibrate.ts',
    reason:
      'a thin entry point that wires lib/app/calibration/cli.ts to the file ' +
      'system, the database, the judges and process.exit, run by hand. The ' +
      'command is in cli.ts, which stays gated and has its own tests.',
  },
  {
    // HowDoesThisLand (t-37), by name.
    pattern: 'scripts/app/calibration/record-prototype.ts',
    reason:
      'a tsx entry point run by hand to record the prototype calibrate() ' +
      'totals: it copies prototype/src/engine.js to a temp directory, imports ' +
      'it from there and writes tests/fixtures/app/calibration/. Nothing ' +
      'imports it; parity.test.ts checks what it wrote.',
  },
  {
    // HowDoesThisLand (t-39), by name.
    pattern: 'scripts/app/calibration/measure-judge-model.ts',
    reason:
      "a development tool run by hand that rebinds the install org's judges and " +
      'calls the real providers (a paid run, left to the end-of-project checks, ' +
      't-42). Its work is the calibration runner and runJudges, which are gated ' +
      'and tested; what it adds is argument parsing and the bind-and-restore.',
  },
  {
    // HowDoesThisLand (t-39), by name.
    pattern: 'scripts/app/grant-judge-provider.ts',
    reason:
      'a thin entry point run by hand once per environment. It calls ' +
      'grantJudgeProviderToAllOrgs, which stays gated and is tested in ' +
      'tests/unit/lib/app/workspaces/judge-provider-grant.test.ts, and prints ' +
      'its summary.',
  },
];

/** One test that must run regardless of what the module graph says. */
export interface AppAlwaysRunTest {
  /**
   * Repo-relative path, forward slashes. Must exist — a typo fails the guard.
   *
   * It does not have to live under `tests/`: a colocated
   * `lib/billing/boot-order.test.ts` is fine, as is `.spec.ts`, matching what
   * the selection side already collects. What it must be is a test file the
   * runner can hand to `vitest` as an argument, in a directory
   * `vitest.config.ts` collects — `tests/e2e/**` is excluded there, so a spec
   * declared inside it would exist, pass every other check, and never run.
   *
   * (The example is deliberately not `lib/framework/…`. That tier is reserved
   * and `tests/unit/reserved-fork-tiers.test.ts` holds it empty unless the
   * checkout declares it in `lib/app/reserved-tiers.ts` — a second decision,
   * and not one this seam should walk you into by example.)
   */
  path: string;
  /**
   * What tree state it reads, i.e. why no import chain reaches it.
   *
   * Keep it concrete: "reads the tree" is not a reason, *"reads
   * `prisma/seeds/` off disk and nothing imports a seed file"* is. The reason
   * is what tells the next person whether their new test belongs here.
   */
  reason: string;
}

/**
 * Whole-tree tests this fork adds to Sunrise's own always-run list.
 *
 * The case this is for: a test whose **subject is the repository**, not a
 * module — it globs a directory, parses a schema, greps for a call site, or
 * runs a tool over the tree. `vitest --changed` selects by import graph, and no
 * import chain reaches a test like that, so the change it exists to catch is
 * precisely the change that will not select it.
 *
 * **A scoped run is a pre-flight, not the last gate.** CI's `test-full` job runs
 * the whole suite on every PR while `CI_TEST_SCOPE` is `full` (the default), so
 * a list one entry short costs a local run that misses something CI then
 * catches. On a fork that sets `CI_TEST_SCOPE=changed`, CI's `test-changed` job
 * runs the same scoped runner on PRs, so these entries run there too, but the
 * whole suite runs only on push to `main` — a list one entry short ships the
 * miss to `main` rather than to a PR. See `.context/testing/scoped-runs.md`.
 *
 * @example
 * ```ts
 * export const appAlwaysRunTests: AppAlwaysRunTest[] = [
 *   {
 *     path: 'tests/unit/prisma/seeds/framework-boot-order.test.ts',
 *     reason:
 *       'reads `prisma/seeds/` off disk to hold `_framework/` sorting after the core ' +
 *       'seeds and before any leaf directory. Nothing imports a seed file, and a rename ' +
 *       'errors nowhere — a leaf seed just stops finding its rows.',
 *   },
 * ];
 * ```
 */
export const appAlwaysRunTests: AppAlwaysRunTest[] = [
  {
    // HowDoesThisLand (t-12).
    path: 'tests/unit/lib/app/prototype-guard.test.ts',
    reason:
      'walks the source tree for import specifiers that resolve into ' +
      'prototype/. The file that adds such an import is, by definition, one ' +
      'no import chain connects to this test.',
  },
  {
    // HowDoesThisLand (t-12).
    path: 'tests/unit/scripts/app/baseline/fixtures.test.ts',
    reason:
      'reads prototype/ and tests/fixtures/app/engine-baseline/ off disk to ' +
      'check the recorded sha256 values against the engine, model and eval ' +
      'set. Nothing imports either, so an edit to prototype/src/engine.js ' +
      'reaches this test through no import chain.',
  },
];

/**
 * One source file allowed to read `AiWorkflowExecution`, `AiConversation` or
 * `AiMessage` without going through `lib/orchestration/access/`.
 *
 * The shape mirrors the core roster's — see
 * `lib/orchestration/access/ownerless-surfaces.ts` for the rule, the reasons
 * the core entries give, and what each disposition means.
 */
export interface AppOwnerlessSurfaceException {
  /** Repo-relative path, forward slashes. Must exist and must still read one of the models. */
  path: string;
  /**
   * `'by-design'` — the file has no caller to scope to, or scopes by a road
   * the helper does not offer, and that is the intended end state.
   * `'known-gap'` — it should go through the helper and does not yet; `tracking`
   * names where the fix lives, and the entry leaves when the fix lands.
   */
  disposition: 'by-design' | 'known-gap';
  /**
   * Why, in the terms the next person needs — at least 20 characters, and
   * concrete: *"a machine caller authenticated by HMAC, with no admin whose
   * rows it could be narrowed to"* is a reason; *"background job"* is not.
   */
  reason: string;
  /** For `'known-gap'` only: the issue or Hub task that closes it (`#773`, `t-694`). */
  tracking?: string;
}

/**
 * Files in this fork that read an ownerless-capable model outside the access
 * helpers, and why each is allowed to.
 *
 * The case this is for: a fork route or job of its own that queries
 * `prisma.aiConversation` / `aiWorkflowExecution` / `aiMessage` (or the tables
 * in raw SQL) and legitimately does not go through `adminCanViewConversation`,
 * `conversationVisibilityWhere`, `adminCanViewExecution` or
 * `executionVisibilityWhere`. The roster test
 * (`tests/unit/scripts/ci/ownerless-surfaces.test.ts`) is
 * derived from the source, so **your file fails it the first time it lands** —
 * that is the check working. Import the helper if the read is an admin
 * surface; declare it here if it is not, and say why.
 *
 * The entry is validated the way core's are: the file must exist and still
 * read one of the models (an entry for a file that now imports the helper is
 * reported as stale), the reason must be at least 20 characters, a
 * `'known-gap'` must carry `tracking`, and a path may appear once.
 *
 * @example
 * ```ts
 * export const appOwnerlessSurfaceExceptions: AppOwnerlessSurfaceException[] = [
 *   {
 *     path: 'lib/app/billing/usage-rollup.ts',
 *     disposition: 'by-design',
 *     reason:
 *       'nightly rollup summing `totalCostUsd` over every execution into a per-org ' +
 *       'ledger row — a platform job with no caller to scope to; the rows it writes ' +
 *       'are what the org-scoped billing page then reads.',
 *   },
 * ];
 * ```
 */
export const appOwnerlessSurfaceExceptions: AppOwnerlessSurfaceException[] = [
  {
    path: 'lib/app/feedback/conversation.ts',
    disposition: 'by-design',
    reason:
      'a writer reading their own conversation with the feedback listener (t-116): every ' +
      'read names the caller as `userId` (and the listener as `agentId`), so a thread nobody ' +
      'owns can never match, and there is no admin whose view the helper would decide.',
  },
  {
    path: 'lib/app/feedback/context.ts',
    disposition: 'by-design',
    reason:
      'what a feedback report is about (t-118): the read names the report’s own ' +
      '`conversationId` and its writer as `userId`, so a thread nobody owns can never match. ' +
      'A platform admin sees it only while that writer’s agreement on the report stands ' +
      '(`contextAccess`, checked first); core’s conversation policy would refuse them, ' +
      'by design, since the conversation is the writer’s.',
  },
];
