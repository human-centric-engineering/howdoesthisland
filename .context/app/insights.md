# Insights

The admin panel can tell a platform admin about the platform (users, credits,
codes), but it can't answer product questions. Do people who sign up get to a
first review? Do they rewrite, compare or share after it? Does their score go
up? Which way in do they use? Where do reviews fail or get refused? Insights is
the platform-admin page that answers them (f-insights).

This page is the spec for the whole feature: what each figure means, and where
it comes from. **The facts** (t-120), **the counted actions** (t-121), **the
read API** (t-122), **the page** (t-123) and **one workspace** (t-124) are its
parts.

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

## The read API

Six routes, one per section of the page, each `GET` and each for a platform
admin only (`withAdminAuth`). An org admin who is not a platform admin is
refused, as a signed-out caller is. Each is declared in
`lib/app/api/registry.ts` with its response schema (`lib/app/insights/wire.ts`,
which the page parses with too).

| Route                                  | What it answers                                                                                                                                                                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/admin/insights/activity`  | Each day of the range, and its totals: reviews by kind (`quick`, `full`, `focused`, `comparison`, `batch`) and by way in (`app`, `api`, `mcp`), free review codes redeemed, rewrites, comparisons, batches, shares, coaching started, quick scans with and without an account, reports opened and PDFs downloaded. |
| `GET /api/v1/admin/insights/funnel`    | The workspaces made in the range: how many have reached each step by now, and the median hours from sign-up to it.                                                                                                                                                                                                 |
| `GET /api/v1/admin/insights/lift`      | The score lift from comparisons made in the range that had an original: overall, by appeal and by framework version.                                                                                                                                                                                               |
| `GET /api/v1/admin/insights/friction`  | Reviews by how they ended, judge failures, failures by code, refusals at request, intake refusals, deletes, reviews kept nowhere, and coaching started against coached rewrites.                                                                                                                                   |
| `GET /api/v1/admin/insights/retention` | Active workspaces by UTC week (Monday to Sunday, named by its Monday), and cohorts by the week a workspace was made, over every week the range touches.                                                                                                                                                            |
| `GET /api/v1/admin/insights/feedback`  | Feedback reports sent in the range, by kind, status and report section (`none` for none, `other` for a section the report no longer has). Read live from `FeedbackReport`; never their words, and no AI for themes.                                                                                                |

**The range.** `from` and `to` are UTC days, both included. Left out, `to` is
today and `from` the 30th day back. A range is at most 366 days; a longer one,
a day that isn't real, or `to` before `from` (including a `from` after today
with `to` left out) is refused (400) before anything is read, each in the
shape a bad query param is (`details.errors[].path` and `message`).

**Small cells are hidden.** Every count is the number, or `"<5"` when it is 1
to 4 (owner ruling, 2026-11-29). Nought is shown: it picks out nobody. A mean
or median over a hidden count is `null`. A total is hidden on its own count,
never added up from hidden cells, so a range's total can show what its days
hide. The count is of what the cell counts (reviews, workspaces, reports),
not of the workspaces behind it.

**What hiding is for** (owner, 2026-11-30): it keeps a writer from being
picked out of a chart at a glance. It does not stop a platform admin working
a hidden count out on purpose, by asking for two ranges a day apart or by
taking the shown parts from a shown total. That admin can already see each
workspace through the admin pages and support access, so the API keeps its
figures exact rather than snapping ranges to whole weeks or hiding a second
cell beside each hidden one.

**Kinds of review**, for activity: run for a comparison or a batch, else by
the profile asked for. `quick` and `full` are themselves, and `focused` is a
catalogue group or the writer's own judges.

**The funnel's steps** are signed up (the workspace made), first review,
second review, first completed rewrite or comparison with a scored draft
(whichever came first; a comparison whose drafts all failed, or that was
deleted running before any was scored, has none), and first share. **A review** here is a review run
on its own that ended with a report (`COMPLETED` or `PARTIAL`), or one
comparison or batch, however many drafts or items it had (owner, 2026-11-30):
"second review" is about coming back, so three drafts sent at once are one. A
comparison counts once a draft was scored (one deleted while running counts
if a draft had been scored by then). A batch counts once one of its items'
reviews ended with a report: a batch's fact holds no outcome, so its items are
the reviews made for a batch in the minute before it (they are written in one
transaction, the reviews first). Each counts
the workspaces that have done it by now, in any order. The time is the median
hours from sign-up to the step, not from the step before: steps aren't always
taken in order (a writer can compare before a second review), and a
difference of medians isn't a median.

**The lift** uses comparisons with an original and a scored draft. Its mean
original score, mean draft score, mean difference and how many improved are
given overall, by appeal (from the comparisons with both sets of appeal
scores) and by framework version. Not by project: a project is one
workspace's, so its lift belongs in the drill-down (t-124).

**Intake refusals aren't broken down by code.** The counter holds no code
(t-121), so friction gives their number only.

**Across workspaces, as system.** Facts and counts are tenant-owned, so each
read runs in `runAsSystem` with a reason (`app.insights: activity`, …), which
logs it. Each read selects the columns its figure needs. None is a copy, a
judge reply, a feedback message, a user id or a workspace's name, and no
response carries a workspace id. The install org is left out of the funnel
and retention: it holds only the install-wide quick scan counts.

**One workspace** (t-124): `GET /api/v1/admin/insights/workspaces/{id}`,
with the same range, for a workspace whose figures stand out. It gives its
reviews by kind, way in and how they ended, judge failures, rewrites (failed
and coached), comparisons, batches, shares and every counted action; each UTC
week of the range with what was made and the mean overall score of its
reviews that ended with a report and a score; the lift overall and **by
project**; when the workspace was made; and its first and latest activity
ever (any fact or counted action), not only in the range. It's read from the facts and counts alone, so a
period's figures stay after the workspace's own purge.

- **Exact counts.** Nothing is hidden within one workspace (owner ruling,
  2026-11-29): hiding is for breakdowns across workspaces.
- **Still no content.** No copy, no judge reply and no person. It names the
  workspace and its projects (a project deleted since has a `null` name: the
  facts keep only its id). Reading a review still needs the workspace to grant
  support access.
- **Platform admins only**, as the rest: an org admin is refused for their
  own workspace too. It runs as system with a reason naming the workspace
  (`app.insights: workspace <orgId>`).
- **Not found** (404) for no such workspace, and for the install org, which
  isn't one.

**Cost.** Each section reads its facts for the range and adds them up in
code (`lib/app/insights/figures.ts`, pure, so each figure is tested against a
hand-written population). That is one narrow row per review in the range. Move
the adding up into SQL once a year's range holds more than about a million
facts, or once a section takes more than a second or two.

## The page

**HowDoesThisLand → Insights** in the admin sidebar (`lib/app/admin-nav.ts`),
at `/admin/insights`. Like the routes, it is for platform admins only: it is in
no org tier, so an org admin is sent away by the admin layout.

**One range drives the page.** `from` and `to` are in the URL, as the API takes
them. The server page (`app/admin/insights/page.tsx`) reads the six routes at
once, in parallel, with that range. Changing it (the form, or a quick range of
the last 7, 30, 90 or 365 days) is one navigation, never a request per section
from the browser. A range the API would refuse is set aside for the last 30
days, and the form says why. A failed read throws to the admin error boundary
rather than drawing empty charts.

**Each section says what its figures mean** in a line under its title, and
more behind an ⓘ. A section with nothing in the range says so instead of
drawing empty axes. So do the daily activity chart and the weekly retention
chart when every count in them is hidden.

**Hidden counts are labelled, never drawn.** A "<5" reads as such, with what it
means on hover, and has no bar. The daily reviews chart is the one chart with
several colours: five kinds in a fixed order, from the validated reference
palette (light and dark). It has a legend, a hover tooltip and a table view,
because some of its colours fall below 3:1 contrast on white. Everything else
is one hue: meter lists (a name, a bar and a figure per row), the weekly
columns, and the cohort table shaded by the share of a cohort still active.

**One workspace** opens from the picker under the range form, at
`/admin/insights/workspaces/{orgId}` with the same range. The picker's list is
the admin organisations list (`GET /api/v1/admin/orgs`, install org left out),
read with the sections, so the main page still shows no figure per workspace.
The drill-down has its own range form and four sections (activity, week by
week, friction, score lift), with exact counts. Its header links to the
workspace's organisation page, where support access shows, and its breadcrumb
names the workspace. `/admin/insights/workspaces` itself leads to Insights.

**Feedback figures lead to the inbox**, filtered by that kind, status or
section, and by the page's range. "No section" and a section the report no
longer has are named, not linked, because the inbox can't filter by them.

The components are in `components/app/admin/insights/`. Each renders a
response parsed with its route's own schema, so the page shows only what the
routes carry: no copy, no judge reply and no person.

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
- `tests/unit/lib/app/insights/figures.test.ts`: each section's figures
  against a hand-written population, the small cells at the threshold (4
  hidden, 5 shown), the days and UTC weeks, and that a total is hidden on its
  own count.
- `tests/unit/app/api/v1/admin/insights/routes.test.ts`: every route refuses a
  signed-out caller, a USER, and an org admin or owner who is not a platform
  admin, before any read. Each answers its schema, reads as system with its
  reason logged, asks for no person or content, and answers none even when a
  read returns some. It also checks the range's default, bounds and refusals.
- `tests/unit/components/app/admin/insights/sections.test.tsx`: each section
  from a response shaped as its route answers it, with its empty state, and
  hidden counts labelled and not drawn. `range-form.test.tsx`: a range is one
  navigation, and a refused one goes nowhere. `range.test.ts`: the URL's
  range, set aside when the API would refuse it.
- `tests/unit/app/admin/insights/page.test.tsx`: the page reads each route
  and the organisations list once, all at once, with the URL's range, and
  offers the picker every workspace but the install org.
- `tests/unit/app/api/v1/admin/insights/workspace-route.test.ts`: the
  drill-down over a stateful fake of the rollup. A seeded workspace's exact
  figures, the same after its period is purged (source rows gone, links set
  null), nothing of another workspace's, and only its own facts and counts in
  the range read. An org admin or owner is refused for their own workspace,
  before any read; it reads as system with a reason naming the workspace; no
  person, copy or reply in the response or the reads; 404 for an unknown
  workspace and the install org; 400 for a bad id or range.
- `tests/unit/lib/app/insights/figures.test.ts` (`workspaceFigures`): exact
  counts, the range's edges, which reviews a week's mean is over, and the
  lift by project's order. `tests/unit/components/app/admin/insights/workspace.test.tsx`:
  the drill-down's sections and the picker.
  `tests/unit/app/admin/insights/workspaces/page.test.tsx`: the drill-down
  page reads its route once, with a 404 as not found.
- `tests/unit/lib/app/admin-nav.test.ts`: the sidebar entry has no tier, and
  the page opens to a platform admin only.
- `tests/unit/lib/app/retention/purge.test.ts`: the purge records facts before
  deleting, and a one-day window loses no day. A failed pass still purges.
- `tests/unit/app/api/v1/{assessments,comparisons,batches}/routes.test.ts`:
  deleting a review, comparison or batch records its facts while the row
  still exists; and a comparison marks the original that joined as it was
  (`reused`).
