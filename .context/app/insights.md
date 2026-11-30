# Insights

The admin panel can tell a platform admin about the platform (users, credits,
codes), but it can't answer product questions. Do people who sign up get to a
first review? Do they rewrite, compare or share after it? Does their score go
up? Which way in do they use? Where do reviews fail or get refused? Insights is
the platform-admin page that answers them (f-insights).

This page is the spec for the whole feature: what each figure means, and where
it comes from. **The facts** (t-120) and **the counted actions** (t-121) are
the parts that exist so far. The read API (t-122), the page (t-123) and the
per-workspace drill-down (t-124) add their sections as they land.

## Why the figures need a store of their own

Retention deletes the rows. A workspace's purge (`lib/app/retention/purge.ts`)
deletes reviews older than its window, which can be as short as **one day**.
Their rewrites and shares go with them, and a writer can delete a review at
any time. A chart read from `Assessment` would therefore shrink every night,
and last quarter would hold only what nobody deleted.

So every finished review, rewrite, comparison, batch and share gets one
**fact**, an `InsightFact` row that outlives it. A fact holds what the figures
need and nothing else: no copy, no judge reply, and no person.

## The facts

`InsightFact` (`prisma/schema/app.prisma`, `app_insight_fact`). It's one row
per source row, and `kind` says which kind of source:

| Kind         | Written when                                                                                                      | What it holds beyond `occurredAt` (the source's `createdAt`)                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `REVIEW`     | The review has settled: ended (completed, partial, failed or cancelled), with no judge still landing on a cancel. | `finishedAt`, `status`, `via`, `profile`, `setKind`, `frameworkVersionId`, `projectId`, `overall`, `appeals`, `judgeFailures`, `errorCode`. |
| `REWRITE`    | The rewrite has completed or failed.                                                                              | `finishedAt`, `status`, `focus`, `errorCode`, `coached`.                                                                                    |
| `COMPARISON` | None of its reviews is still queued or running.                                                                   | `frameworkVersionId`, `projectId`, `members`, and the score lift: `overall`, `appeals`, `baseOverall`, `baseAppeals`.                       |
| `BATCH`      | None of its reviews is still queued or running.                                                                   | `frameworkVersionId`, `projectId`, `members`.                                                                                               |
| `SHARE`      | The link has been made.                                                                                           | Nothing more.                                                                                                                               |

A fact is **written once and never updated**. Its source column
(`assessmentId`, `rewriteId`, `setId` or `shareId`) is unique and SET NULL. That
makes a second pass a no-op, and it means the fact stays once its row is gone.
The `app_insight_fact_one_source` CHECK lets a fact name at most one source.

Facts are the workspace's: tenant-owned (`org_isolation`), included in the org
export (`lib/app/org-export.ts`, section `insightFacts`), and deleted with the
workspace when it is erased (owner ruling, 2026-11-29). No fact names a
person, so a person's erasure and subject export don't touch them.

### Who writes them

`recordInsightFacts()` (`lib/app/insights/facts.ts`) records every final row
in the workspace that has no fact yet. It is called from three places:

- **The tick**, hourly per workspace (`app:insight-facts`, `lib/app/jobs.ts`).
  The first pass over a workspace is its backfill, because nothing has a fact
  yet.
- **The retention purge**, before it deletes anything, at the purge's own
  time. Without this, a review in a one-day window could age out between two
  ticks and its day would be lost. Once the pass has run, the purge deletes
  only reviews whose facts are written: the review's own, and those of its
  rewrites and shares, which go with it. That condition is in the delete
  itself. A review that settles, or a rewrite that ends, after the pass is
  kept for the next day's. If the pass fails, it is logged at error level and
  **the purge goes ahead without the condition**: retention is a promise to
  the workspace, and the figures are ours.
- **Deleting** a review, comparison or batch (`recordFactsBeforeDelete`), for
  that row and what goes with it. If this fails, it is logged and the delete
  goes ahead.

**Settled, as the purge means it.** A review is recorded once it is settled
(`settled()`, `lib/app/assessments/settled.ts`), the same rule the purge
deletes by. That means it has ended, and a cancelled one has no judges still
landing on it. So a fact is never written from a review whose last judges
are still arriving, and every row the purge deletes was already eligible.

**What a writer deletes is recorded as it stands.**

- A review that has ended is recorded as it goes, settled or not, since
  nothing will settle it later. So are its rewrites that have ended. One still
  running has nothing final to record: it goes with the review, and its delete
  is counted (t-121).
- A comparison or batch being deleted is recorded even with reviews still
  running, with the scores it has, because its row is about to go. Only a set
  of the kind the delete is for is recorded: `DELETE /api/v1/batches/{id}`
  with a comparison's id answers 404 and records nothing.
- A review deleted while it is still running has nothing final to record. The
  delete itself is counted where it happens (t-121).

The kind of set a review was run for is kept on the review itself
(`Assessment.madeFor`), not read from the set. Deleting a set takes its
members with it, so without this its reviews would later count as reviews on
their own.

## The counted actions

Some of the most telling actions leave no row: nothing a fact could be
written from. Each adds one to a counter instead, an `InsightCount` row
(`prisma/schema/app.prisma`, `app_insight_count`) per workspace, UTC day and
metric. The row holds the key and the count. It has no user, no content, and
no record of any one action. Owner ruling, 2026-11-29: count them,
anonymously, and say so in the privacy notice (below).

| Metric                    | Counted when                                                                                                                                                                                                      | Where                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `QUICK_SCAN_SIGNED_IN`    | A quick scan is answered with the full result: a member's session or an API key.                                                                                                                                  | `POST /api/v1/scan`                                                                  |
| `QUICK_SCAN_SIGNED_OUT`   | A quick scan is answered with the scores and a caveat: no account, or a session whose workspace is refused.                                                                                                       | `POST /api/v1/scan`                                                                  |
| `INTAKE_REFUSED`          | Intake refuses the file or page a review is asked for (an `IntakeError`: its type, size, pages, no text, unreadable, a page it can't fetch), or an upload refused as too large before it is read (413).           | `POST /api/v1/assessments` (stored or not), `POST /api/v1/contents` (a batch's file) |
| `REVIEW_REFUSED_CREDITS`  | A review, comparison or batch is refused 402 `INSUFFICIENT_CREDITS` when it is requested.                                                                                                                         | `lib/app/usage/budget.ts`, every check at request                                    |
| `REVIEW_REFUSED_BUDGET`   | The same, 402 `BUDGET_EXCEEDED`.                                                                                                                                                                                  | `lib/app/usage/budget.ts`                                                            |
| `REWRITE_REFUSED_CREDITS` | A rewrite is refused 402 `INSUFFICIENT_CREDITS` when it is requested.                                                                                                                                             | `reserveRewriteBudget`                                                               |
| `REWRITE_REFUSED_BUDGET`  | The same, 402 `BUDGET_EXCEEDED`.                                                                                                                                                                                  | `reserveRewriteBudget`                                                               |
| `REVIEW_DELETED_RUNNING`  | A writer deletes a review that has not ended. It has no fact (a fact is written once a review ends), so this is its only trace.                                                                                   | `DELETE /api/v1/assessments/{id}`                                                    |
| `REVIEW_DELETED_SOON`     | A writer deletes a review within `DELETED_SOON_MS` (10 minutes) of its report being ready (`COMPLETED` or `PARTIAL`): long enough to read the report, short enough that it was this result they did not want.     | `DELETE /api/v1/assessments/{id}`                                                    |
| `REVIEW_DELETED_LATER`    | A writer deletes any other review that has ended: its report was ready longer ago, or it failed or was cancelled, so it had no report to turn down.                                                               | `DELETE /api/v1/assessments/{id}`                                                    |
| `REVIEW_KEPT_NOWHERE`     | A `store: false` review has run and answered. Counted here, not derived: a `CHARGE` credit entry is written only when the workspace uses credits and the run cost something.                                      | `createAssessment` (the route and the MCP tool)                                      |
| `REPORT_OPENED`           | A review's report is opened: `GET /api/v1/assessments/{id}?view=report` for a review with a result. The report page sends `view=report`; a read without it (the rewrite drawer, an API client polling) isn't one. | `GET /api/v1/assessments/{id}`                                                       |
| `REPORT_PDF_DOWNLOADED`   | A report's PDF is sent, rendered or from the cache.                                                                                                                                                               | `GET /api/v1/assessments/{id}/report.pdf`                                            |
| `COACHING_STARTED`        | A coaching conversation starts. **Not counted yet**: the conversation is t-110, which counts it when it lands.                                                                                                    | t-110                                                                                |

**Not counted.** A refusal of a stored review as it is claimed, after it
waited in the queue: that review ends `FAILED` with `errorCode`
`INSUFFICIENT_CREDITS` or `BUDGET_EXCEEDED`, and its `REVIEW` fact records it.
A 429 when the budget check can't get its lock. A shared link's report opened
by whoever it was sent to. A deleted comparison or batch, whose facts are
written as it goes.

**The quick scan has no workspace**, so it is counted on the install org
(`INSTALL_ORG_ID`), entered as a public write is (`public-form`), whoever is
calling. Those two metrics are install-wide figures, never one workspace's:
they appear in the install org's export, and no workspace's erasure removes
them.

**A refusal is counted on the workspace the budget check was for**
(`countActionFor`, with the `orgId` the check is handed), not read from the
context.

**Counting never breaks the action.** `countAction()` and
`countInstallAction()` (`lib/app/insights/counts.ts`) never throw. A write that
fails is logged at warn (`Insight count not written`) and the scan, refusal,
delete or download answers exactly as it would have. The count is awaited, so
a serverless function doesn't stop before it lands. It is one upsert on the
workspace, day and metric (`INSERT … ON CONFLICT`), so actions arriving
together make one row.

**Whose they are.** Counts are the workspace's, like facts: tenant-owned
(`org_isolation`), in the org export (`lib/app/org-export.ts`, section
`insightCounts`), and deleted with the workspace when it is erased. No count
names a person, so a person's erasure and subject export don't touch them.

**The privacy notice** (`/privacy`) says what is counted, in the usage line of
"Information We Collect": per workspace, and the quick scans across the whole
service. It leaves out coaching until t-110 counts it. The page is Sunrise's and reads the catalogue, so
the line is an override in `lib/app/messages.ts` (`PRIVACY_USAGE_LINE`), not an
edit to the page.

## What each figure means

These are the definitions the read API (t-122) computes from facts and from
rows that are never purged. A figure counts a fact on the day of its
`occurredAt`.

**Kinds of review.** `profile` gives `quick`, `full`, a catalogue group, or
`custom`. `setKind` gives `BATCH` or `COMPARISON` for a review run for one
(`Assessment.madeFor`, which the comparison and batch services write), and none
for a review on its own. A review that **joined** a comparison as it was (the
original in Review this draft) isn't run for it: `AssessmentSetMember.reused`
marks it, `createComparison` sets it, and it leaves `madeFor` as it was. Rows
stored before t-120 were backfilled by the migrations. A member counts as
reused when its review was made more than a minute before the set, and
`madeFor` comes from the sets the review was not reused in.

**Ways in.** `via` is `APP` (the web app), `API` (an API key) or `MCP`. A free
review code isn't a way in. It gives credits, and credits are pooled, so a
review can't be traced to a code. Redemptions are shown beside the ways in, read
from `ReviewCodeRedemption`, whose rows are never deleted.

**Score lift.** The "17 → 69": the original review's overall against the
rewritten draft's, from comparisons that have an original (Review this draft,
t-84). It uses `baseOverall` against `overall`, and `baseAppeals` against
`appeals` for lift by appeal. With several new drafts, the best-scoring one is
used. A comparison of new drafts only has no original, so no lift. Drafts are
not otherwise linked to each other until f-editing, so a writer who edits by
hand and reviews again isn't counted.

**Coached rewrite.** A rewrite made after a coaching fact was saved from its
review (`CoachingFact.sourceAssessmentId`). A rewrite row records no coaching
of its own.

**Funnel.** It's counted per workspace from its `Org.createdAt` (a personal
workspace is made at sign-up). The steps are first review, second review, first
rewrite or comparison, and first share, each read from the workspace's earliest
facts of that kind. The time between steps comes from the same timestamps.

**Retention.** Counted as active **workspaces** per week (any fact that week),
and as cohorts by the week a workspace was made. Not active writers per week:
counting distinct people across days whose rows have been purged would need a
record of each person's activity, which this feature doesn't keep. A
personal workspace is one writer, so for most accounts the two are the same.

**Friction.** Failed and cancelled reviews and judge failures come from
`REVIEW` facts (`status`, `judgeFailures`, `errorCode`). A review refused for
credits or budget while being claimed has `errorCode` `INSUFFICIENT_CREDITS`
or `BUDGET_EXCEEDED`. Refusals at the request, intake refusals, deletes, and
reviews kept nowhere (`store: false`, which leave no row) are counted actions
(above).

**Coached rewrite left unfinished.** Coaching conversations started
(`COACHING_STARTED`) against coached rewrites (`REWRITE` facts with
`coached`). It reads nothing until t-110 counts its starts.

## What is lost, and when

- **A comparison whose original is purged before its draft's review ends**
  records no lift: by the time the comparison is final, the original's scores
  are gone. This needs a retention window shorter than one review run.
- **Rows deleted between two ticks while the pass fails** are lost. Each
  failure is logged at error level.
- **An original compared within a minute of its own review, before t-120**, was
  backfilled as a new draft rather than as reused. That comparison then has
  no lift, and its original may stand as its best draft. Comparisons made
  since t-120 record `reused` as they are made.
- **A draft deleted from a comparison that is still running** leaves the
  comparison. When the comparison is recorded later, it counts the draft in
  `members` but its scores are gone from the lift. The draft's own `REVIEW`
  fact keeps them.
- **A delete that fails after its facts are written** leaves the row with a
  fact recorded as it stood. For a cancelled review whose last judges were
  still landing, that fact misses whatever they add. Writing the facts inside
  the delete instead would let a failure to write them stop the writer's
  delete.
- **An original deleted from a comparison that is still running** takes the
  lift with it: when the comparison is recorded, it has no original to
  measure against. Recording the comparison early instead would freeze it
  before its drafts finish, which loses more.

## Cost

The hourly pass finds what is unrecorded by an anti-join (`insightFact: null`)
over everything the workspace still keeps: its settled reviews, ended
rewrites, shares and sets. That stays small while workspaces keep months, not
years. Bound it by a watermark once a workspace keeps more than about 100,000
reviews, or once the tick's log line shows the pass taking more than a few
seconds.

## Tests

- `tests/unit/lib/app/insights/facts.test.ts`: a stateful fake of the source
  rows and facts. Each kind's fact is checked against a hand-written
  population. It also checks that only final rows are recorded, that a second
  pass writes nothing, that the SET NULL keeps facts after their rows go, and
  that the lift picks the original and the best draft.
- `tests/unit/lib/app/insights/counts.test.ts`: the counter's one upsert,
  its key and nothing else, the UTC day, the delete metrics' window, the
  install org for the quick scan, and that a failed write never throws.
- Each counted action at its call site, with a failing count answering the
  same: `tests/unit/app/api/v1/scan/route.test.ts`,
  `tests/unit/app/api/v1/assessments/{routes,report-pdf}.test.ts`,
  `tests/unit/lib/app/usage/budget.test.ts`, and the batch upload's tests.
- `tests/unit/lib/app/retention/purge.test.ts`: the purge records facts before
  deleting, and a one-day window loses no day. A failed pass still purges.
- `tests/unit/app/api/v1/{assessments,comparisons,batches}/routes.test.ts`:
  deleting a review, comparison or batch records its facts while the row
  still exists; and a comparison marks the original that joined as it was
  (`reused`).
