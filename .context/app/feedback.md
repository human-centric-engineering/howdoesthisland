# Feedback

Most writers who think a review missed the point never say so: `/contact` is
the only way to reach us, and it is a long way from the report. Feedback
gives them a way to tell the HowDoesThisLand team that a review or rewrite
doesn't land, what they want next, or what broke, right where it happens
(f-feedback).

This page covers **the report and the writer's routes** (t-114), the
"Doesn't land with me" control, the Feedback entry and Your feedback
(t-115), the feedback conversation (t-116) and the feedback inbox (t-117).
What a report is about, shared with the writer's agreement (t-118), and
calibration candidates (t-119) have their sections.

## The report

`FeedbackReport` (`prisma/schema/app.prisma`, `app_feedback_report`):

| Field                    | What it holds                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `kind`                   | `review` (the review doesn't land), `rewrite` (a rewrite got it wrong), `request`, `bug`, `praise`, `other`.                         |
| `assessmentId`           | The review it is about, or none: a request from anywhere in the app, or a review since deleted or purged.                            |
| `rewriteId`              | The rewrite it is about, always one of `assessmentId`'s.                                                                             |
| `section`, `item`        | Which part of the report: the section's id (`verdict`, `recommendations`…) and the report's own key for the item (`rec-3`, `ethos`). |
| `message`                | What the writer wrote, as they wrote it.                                                                                             |
| `summary`                | The summary they confirmed at the end of a feedback conversation (t-116).                                                            |
| `conversationId`         | That conversation, in core's `AiConversation`.                                                                                       |
| `namedReview`            | Whether it named a review when it was sent, so a review since deleted reads as no longer available (t-118).                          |
| `contextAccess`          | Whether the team may see what it is about: the review with its copy, the rewrite and the conversation (t-118). Off unless turned on. |
| `contextAccessChangedAt` | When that last changed, or none if it never did.                                                                                     |
| `status`                 | `new`, `triaged`, `actioned`, `wont_do`. Only the inbox moves it (t-117).                                                            |
| `statusNote`             | The team's note on where it stands, set in the inbox (t-117).                                                                        |
| `statusChangedAt`        | When `status` last changed, or none if it never has.                                                                                 |
| `calibrationCandidate`   | Whether the team marked it as a calibration candidate (t-119).                                                                       |
| `calibrationNote`        | The team's note on what the judges should have said (t-119).                                                                         |
| `calibrationMarkedAt`    | When it was marked, or none while it is not a candidate.                                                                             |
| `userId`, `workspaceId`  | Who sent it, and the workspace they sent it from.                                                                                    |

A section or item is keyed on the report's ids, never on a section's
number, which shifts when an empty section is left out
(`components/app/report/report.tsx`).

### Whose it is

Feedback is sent to the platform, not kept by the workspace. So:

- **It has no `orgId`.** It is `userOwned` (`lib/app/tenancy-classification.ts`),
  with no row isolation. Every writer route scopes it by `userId` in the query,
  and another writer's report reads as not found. The owner layer enforces the
  same (`lib/app/owner-classification.ts`, `personal`, `enforced`). A platform
  admin is not narrowed and reads them all.
- **A review it names must be in the workspace the writer is acting in.** It
  is read in that workspace before the report is stored, so another
  workspace's id is 404.
- **It outlives the writer, the workspace and the conversation** (owner,
  2026-11-29). `userId`, `workspaceId` and `conversationId` are hand-written
  FKs, `ON DELETE SET NULL`, with drift probes in `lib/app/db-drift.ts`.
  `assessmentId` and `rewriteId` are Prisma relations, `SetNull` too.

## Routes

| Route                         | What it does                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `POST /api/v1/feedback`       | Send a report. Answers it, 201.                                                                     |
| `GET /api/v1/feedback`        | The caller's own reports, from every workspace, newest first, at most 200.                          |
| `PATCH /api/v1/feedback/{id}` | `{ contextAccess }`: grant or withdraw the team's access to what it is about. Nothing else changes. |

A browser session only. An API key is 403: feedback is a person's, and a key
is a workspace's integration. Sending is free: no CopyCredits.

`POST` takes `{ kind, message, assessmentId?, rewriteId?, section?, item?,
contextAccess? }`. A rewrite, a section, an item or `contextAccess` needs an
`assessmentId` (400 otherwise): a note sent as written with no review has
nothing to share. Errors: 404 for a review not in this
workspace, or a rewrite not of it; 429 past `FEEDBACK_REPORTS_PER_HOUR` (30)
attempts from one writer (a refused one counts too) (`lib/app/feedback/limiter.ts`, in memory like the app's
other per-user caps). The route logs that a report arrived, never what it
says.

A `review` report names its review, and a `rewrite` report both the review
and the rewrite; only a `rewrite` report names a rewrite (400 otherwise).

`PATCH` setting what is already set changes nothing, the date included.
Granting on a report that names a review is the workspace's review, so it is
done from that workspace: while acting in another, it is 409
`NOT_IN_REVIEW_WORKSPACE`, which also stops a writer who has left from opening
its review to the team. A report with only a conversation (the writer's own,
kept by the platform) is granted from anywhere, and withdrawing works from
anywhere. Granting on a report with nothing to share (no review that still
exists, and no conversation) is 409 `NOTHING_TO_SHARE`, and such a report
reads `contextAccess: false` whatever the stored flag says.

## Where a writer sends it (t-115)

Two ways in, one form (`components/app/feedback/feedback-form.tsx`):

- **"Doesn't land with me"** (`DoesntLand`, a client island) on a review's
  web report, never in its `print` or `shared` variant: on the verdict, each
  margin note (`copy`, `note-N`), each recommendation (`recommendations`,
  `rec-N`), each appeal (`dimensions`, the appeal's id, under its heading)
  and each dimension (`dimensions`, `dim-<id>`, in its row). The report
  renders them only when the page gives it the review's id
  (`<Report assessmentId>`); it stays a server component. An appeal's or dimension's
  key comes from the framework's id through `reportItemKey`: an id that does
  not fit the item grammar names the section alone rather than send a key
  the route refuses, and a test holds every shipped framework's ids to it. The rewrite drawer
  puts one on each rewrite that has ended, as a `rewrite` report naming it.
- **Feedback** in the app nav: `/feedback`, the same form with no review,
  for requests, bugs, praise and anything else. The nav holds links only, so
  it is a page rather than a dialog opened in place.

The form offers `review` and `rewrite` only where there is one to name
(`kindsFor`), presets the kind from the way in, and, about a review, asks
**"The team may see this review and my copy"** (t-118), with "Show what they'd see"
beside it: off unless the writer turns it on, and sent as chosen. It
says the HowDoesThisLand team reads it, and shows a failed send with
`<SaveError>`.

**Your feedback** (`/settings/feedback`, linked from a section at the foot of
`/settings`) lists what the writer sent, newest first, from one
`GET /api/v1/feedback`, with a switch granting or withdrawing the team's
access to what it is about through `PATCH /api/v1/feedback/{id}`, and "Show
what they'd see" (t-118). A refused grant (from another
workspace, or for a review since deleted) shows the route's words. A report
there cannot be withdrawn: only the team's access changes.

The list spans every workspace, but a review opens only in its own. Each
report carries the `workspaceId` it was sent from, and in a multi-workspace
install the page reads the writer's workspaces (`GET /api/v1/orgs`). It links
"The review it is about" only in the active one; otherwise it names the
workspace to switch to, says it is suspended, or says the writer has left it.
The switch turns on only in the review's own workspace, where a grant can
work, and turns off anywhere. The list shows the most recent
`MAX_LISTED_REPORTS` (200) and says so when it is full.

The dialog will not close while a note is sending: closed then, the writer
would not see it was stored, and would send it again.

## The feedback conversation (t-116)

A one-line note rarely says what to fix. So the form also offers **"Talk it
through first"**: a short conversation with the **feedback listener**, which
asks two or three follow-ups (what they expected, which part, how much it
matters, whether the team may look at the review) and then proposes a
summary. The writer confirms it as it is or edits it, and only then is the
report stored, with `summary` and `conversationId` set. "Send my note as
written" stays on screen throughout.

**The listener** (`lib/app/feedback/listener.ts`) is a platform agent,
`hdtl-feedback-listener`, **`install-only`**: one instance, in the install
org. So the conversation, its messages and its cost rows are the platform's,
never counted against the writer's workspace cap or CopyCredits. They are
still the writer's (`userId`), so `/admin/orchestration/conversations` does
not show them to an admin: core shows a conversation only to its owner, to
someone it was shared with, or when nobody owns it. The team sees one
through the feedback inbox, only with the writer's agreement (t-118).
`visibility` is the
baseline's `internal`, so no agent list a writer can reach shows it. It
starts on Claude Haiku 5.5 (`defaultBinding`), with `monthlyBudgetUsd` $10
and `maxCostPerTurnUsd` $0.05 until the owner sets others; those are the
org's to change, the instructions are code's.

**The model is IP.** The listener is given the writer's words and what the
note is about, never a rubric, weight, judge instruction or score, and its
instructions forbid explaining, guessing at or redoing any of them
(`LISTENER_NO_IP_RULE`, pinned word for word by test). Asked why a review
scored as it did, it asks what the writer expected instead.

**Running a writer's request as the install org** is the security-relevant
part, so nothing the request carries picks the org, the agent or what the
note is about:

| Route                                            | What it does                                                                                                                                                                                  |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/feedback/conversation`             | `{ draft }` starts one: the draft is what `POST /api/v1/feedback` takes, checked in the writer's workspace first. `{ conversationId, message }` takes the next turn. Answers SSE chat events. |
| `POST /api/v1/feedback/conversation/{id}/report` | `{ summary, contextAccess? }`: stores the report from what the conversation holds, with the confirmed summary. 201.                                                                           |

- The agent is pinned by slug; the org is the install org (`asPlatform`,
  `lib/app/feedback/conversation.ts`); the bodies are strict, so an
  `agentSlug`, `orgId` or `contextId` is a 400.
- What the note is about is the conversation's `contextId`
  (`hdtl-feedback-draft`): the report's fields bar the note, as JSON, set when
  it starts. A later turn passes the stored one on, and the listener's context
  block (`lib/app/context-contributors.ts`) says only the kind and the part of
  the review, never an id. The note is the writer's first message.
- Confirming takes only the summary and the team's access (`contextAccess`,
  which a conversation can always have, review or not). The kind, the review,
  the part and the note come from the conversation, and the report is stored
  by `createFeedback` in the writer's workspace, which checks the review there
  again. **One report per conversation**: `conversationId` is unique, so a
  second confirm is 409 `FEEDBACK_ALREADY_SENT`.
- Only the writer's own conversation with the listener is found: another
  writer's or another agent's is 404.
- **One open conversation per writer.** The listener is `internal`, so a
  writer can never archive a conversation themselves, and the chat handler
  counts their active ones against the install org's
  `maxConversationsPerUser`. So starting a conversation archives the writer's
  earlier open ones, and storing a report archives its conversation, which
  then takes no more turns (404; 409 `FEEDBACK_ALREADY_SENT` if that archive
  failed, since a turn also checks for its report). An archived conversation can still be
  confirmed, and so can one whose listener was switched off after it proposed
  the summary. An archived conversation is kept, not deleted.
- A reply refused by a rate limit (429, answered before anything is stored)
  goes back in the box to send again, and the conversation carries on. Any
  other refusal, no answer at all (the server may already hold the reply), a
  budget cap or a broken stream ends it, with the note as written on offer,
  and with a summary the listener already proposed still there to send.
- A writer whose erasure has been asked for takes no turns (403
  `ACCOUNT_BEING_DELETED`), as they send no reports.
- The listener may call its tool more than once in a reply; the batched
  `capability_results` event is read as well, and the last summary stands.
- "Back to my note" returns to the form with its answers as they were, to
  change the note or its kind; the conversation is left to be archived.

**Proposing costs no second call.** The listener's one tool,
`propose_feedback_summary` (`lib/app/feedback/summary-capability.ts`), stores
nothing: it answers the summary with `skipFollowup`, so the turn ends on it
and the dialog reads it from the `capability_result` event. A summary the
writer never confirms makes no report.

**When it cannot go on, the note is sent as written.** The dialog says so,
and makes "Send my note as written" the main button, when:

- the writer has taken `FEEDBACK_TURN_CAP` (8) turns, the note included (409
  `FEEDBACK_TURN_CAP`; the dialog stops offering a reply at the cap too);
- a budget cap refuses the turn (`budget_exceeded`, `org_budget_exceeded`,
  `global_budget_exceeded` or `budget_exceeded_per_turn` in the stream);
- the listener is missing or switched off (503
  `FEEDBACK_LISTENER_UNAVAILABLE`), the stream breaks, or it ends with
  nothing said.

Limits: the consumer chat route's per-user limit (`consumerChatLimiter`,
the same bucket), the listener's own `rateLimitRpm`, and on confirming
`FEEDBACK_REPORTS_PER_HOUR`, shared with `POST /api/v1/feedback`.

The first turn starts once, on mount, behind a ref (React's development
double mount would start two conversations). Closing the dialog does not
abort a turn: the listener finishes the reply, at most one turn's spend, and
nothing is stored. The dialog scrolls on a short screen.

The tool's `AiCapability` row is seeded by
`prisma/seeds/app-howdoesthisland/004-feedback-listener.ts`. On a fresh
database the platform-agents seed runs first and skips the binding with a
warning; the next reconcile (the maintenance tick, or the next seed) makes
it.

**Paid AI**: the routes and the dialog are tested against a stubbed provider.
A real check of the listener's questions is parked in the end-of-project AI
checks.

## The feedback inbox (t-117)

**HowDoesThisLand → Feedback** in the admin sidebar (`/admin/feedback`), for
platform admins only, like CopyCredits and Review codes. The page is in no org
tier, and an org admin who is not a platform admin is refused (403) on both
routes.

| Route                               | What it does                                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/admin/feedback`        | Every writer's reports, newest first, at most 200 with `truncated`, and every framework version for the filter.               |
| `PATCH /api/v1/admin/feedback/{id}` | `{ status, note? }`: move it to any status. `note` replaces the note, `null` or empty clears it, and leaving it out keeps it. |

Filters, all optional: `kind`, `status`, `frameworkVersionId`, `section`,
`from` and `to` (UTC days, both included), and `q`, which matches the writer's
words or the summary (LIKE's wildcards taken literally). The page keeps them in
its URL; one the route would refuse is dropped rather than failing the page,
and a search too long is cut to fit.

Each report shows:

- **its words and summary**, and whether it was sent after a feedback
  conversation. Not the conversation itself in the list: it is the writer's
  (core's admin conversations page shows a conversation only to its owner),
  and the team sees it only with their agreement, under "See what it's about";
- **what it is about**: the review's framework version, the section and item,
  and the workspace by name. A report that named a review since deleted or
  purged says "Review no longer available" (likewise a rewrite, and a
  workspace since deleted). Whether a report named a review is recorded when
  it is sent (`namedReview`, t-118);
- **the writer's agreement** (`contextAccess`), granted or not, read as the
  writer sees it (a grant with nothing left to share is off), with "See what
  it's about" while it stands (t-118);
- **its status**, with the note and the date it last moved.

**Never the review's content.** Of the review a report names, the read selects
only its framework version's id, number and framework name, and a route test
holds the response to that whatever the database returned. Showing the review
waits on the writer's agreement (t-118).

**Read as the system.** `FeedbackReport` has no `orgId`, but the workspace's
name (`Org`) and the review's framework version (through `Assessment`, which
row isolation narrows) are other workspaces' rows, and the framework version
filter joins `Assessment` too. So the list and the status change run in
`runAsSystem` (`lib/app/feedback/admin.ts`).

**Any status may follow any other**, so a report triaged by mistake goes back
to new. The date moves only when the status does, so changing only the note
keeps it.

**A save from a page that has fallen behind is refused.** Each report carries
a `version` (`lib/api/record-version.ts`): a hash of its status and note. The
PATCH must send it as `If-Match` (428 without), and the route locks the row,
compares, and refuses a report that has moved on with 412 `STALE_RECORD`,
writing nothing. So another admin's change is not overwritten, and nor is
erasure's scrub of the note: a page loaded before the writer was erased cannot
put their name back. The panel also sends the note only when the admin edited
it. No `STALE_WRITERS` entry: that manifest covers the columns core's erasure
scrubs, and this one is the app's own.

**The note is the writer's too.** It is part of the report's row, so their
subject export carries it, and erasure scrubs it with the rest. The page says
so beside the field: write it as you would to them. Who changed a status is
not recorded: that would be a second person's id on the writer's row, with its
own export and erasure to answer for, and nothing reads it yet.

## What a report is about, with the writer's agreement (t-118)

An admin often cannot act on "this score is wrong" without seeing what the
writer saw. **One agreement per report, `contextAccess`, lets the team see
what it is about**: the review with the writer's copy (the report in its
`shared` variant), the rewrite a `rewrite` report names, and the feedback
conversation (owner ruling, 2026-11-29). Support access is not a way round it.

**The writer sees exactly what will be shared, first.** Beside the
agreement, wherever it is offered, "Show what they'd see" opens it:

| Where                                              | Label                                                                               | Preview                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------- |
| The form, about a review                           | "The team may see this review and my copy"                                          | `/feedback/preview?kind=…&assessmentId=…` |
| The conversation's confirm step                    | "…this review, my copy and our conversation", or "…our conversation" with no review | `/feedback/preview?conversationId=…`      |
| Your feedback, each report with something to share | as above, for what the report has                                                   | `/settings/feedback/{id}/shared`          |

It is off unless the writer turns it on, and they can withdraw it in Your
feedback. The conversation's confirm step asks afresh, off, whatever the
form said: there it covered the review and copy, here it covers the
conversation too. Sending the note as written instead keeps the form's
agreement. A note sent as written about no review has nothing to share, so
no checkbox. A conversation is always something to share, review or not.

**One builder, one view.** `lib/app/feedback/context.ts` builds what is
shown, and `components/app/feedback/feedback-context-view.tsx` draws it, for
all three:

| Route                                     | Who                 | Answers                                                 |
| ----------------------------------------- | ------------------- | ------------------------------------------------------- |
| `GET /api/v1/admin/feedback/{id}/context` | platform admins     | the context while the agreement stands, else the reason |
| `GET /api/v1/feedback/{id}/context`       | the report's writer | the same, whether or not they have agreed yet           |
| `GET /api/v1/feedback/preview`            | a writer            | the same for a note not sent yet                        |

Each answers `{ state: 'shown', context }` or `{ state: 'refused', reason }`.
A refusal is an answer, not an error, so the page can say why (a 404 would
reach the server page without its reason). The reasons:

- `not_granted` — never turned on; `withdrawn` — turned off;
- `writer_left` — no longer a member of the workspace it came from, which
  counts as withdrawing the workspace's review (owner ruling, 2026-11-29),
  checked on every read. A report that also has its conversation is still
  shown, with the review and rewrite as unavailable: the conversation is the
  writer's own, so it is not the workspace's to withdraw. Refused only when
  nothing else is left;
- `writer_erased` — the account was erased;
- `nothing_left` — the review is deleted or purged and there was no
  conversation.

Only the admin's read needs the agreement; the writer's previews apply every
other rule, so they never show what the team could not see.

**Only what the report shows travels.** The review goes on the wire as a
share link serves it (`shareableAssessment`, `lib/app/reports/share/service.ts`):
the report's fields and the copy, none of the workspace's (no cost, project,
source, brief or judge-run cost). The model is IP (t-67) and never travels:
the page that draws the report reads it in process. A review with no report
yet (running, failed, cancelled) is `not_ready`.

**Read live, never copied.** The review and rewrite are read inside their
workspace (`runAsOrg`), by the report's own ids, through the reader the
review's own route uses; the conversation is read in the install org, by its
id and the writer's. So withdrawal, a deletion and the workspace's retention
apply at once. The conversation shows what was said, never a tool call.

**The page.** `/admin/feedback/{id}`, linked "See what it's about" from a
granted report in the inbox: the conversation and rewrite first (they are
short), then the review, with the section and item reacted to outlined. Each
read is logged with the admin, the report and which parts were shown, never
what they say.

**Existing grants were reset.** The migration renamed `reviewAccess` to
`contextAccess` and turned every grant off, undated: those writers agreed to
the review alone, and carrying it over would have widened their consent to
their conversation without asking.

## Calibration candidates (t-119)

A writer's disagreement with a review is a test case for the judges. **The
team marks a disputed review as a calibration candidate, with a note on what
the judges should have said** (owner ruling, 2026-11-29), and turns it into a
case by hand later (`.context/app/calibration.md`).

| Route                                            | What it does                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `GET /api/v1/admin/feedback/{id}`                | One report as the inbox lists it, with its `version`.                                        |
| `PUT /api/v1/admin/feedback/{id}/calibration`    | `{ note }`: mark it, or change the note on one already marked. The date it was marked stays. |
| `DELETE /api/v1/admin/feedback/{id}/calibration` | Take the mark and its note off.                                                              |

Both writes need `If-Match`, like the status change. The version covers the
status and its note and the mark and its note, so a page loaded before
another admin's save, or before erasure scrubbed a note, is refused (412).
Every write takes the same row lock (`lockedSave` in
`lib/app/feedback/admin.ts`).

**Marked only while the team can see the review.** `PUT` asks
`reportContext` (the rule the team's view applies) and refuses with 409
`REVIEW_NOT_SHARED` unless the review itself is shown: the writer agreed,
has not been erased, is still in the workspace, and the review is there
with its report. A report whose review is gone but whose conversation is
still shared does not count, because calibration tests the judges.

Under the row lock it checks again, from the report's row and the writer's
membership: the grant, the writer, the review still named, and the writer
still in its workspace. A withdrawal, erasure or deletion that lands
between the two checks is refused, not written over. The membership row is
not locked, so a writer who leaves after that read is not caught. The inbox
then shows the mark as no longer shared, because `stillShared` is read live.
`DELETE` needs none of that, so a mark on a
review the writer has since withdrawn can be cleared.

**Withdrawal keeps the mark and flags it.** The inbox computes
`stillShared` for each candidate the same way it computes
`canMarkCandidate`: the grant, the writer, their membership (one query for
the page) and the review with its report (its status and completion date,
never its content). Once it is false, the inbox and the report's page
say not to make it into a case. Clearing it automatically was rejected,
because that would quietly drop the team's note. A case already merged into
the set stays, since it never held the writer's text.

**Nothing of the review is stored.** Only the mark, the note and the date
are written. The review is read to check it, then dropped. The note is the
team's words, not the writer's copy.

**The note is the writer's too**, like the status note: it is in their
subject export, and erasure scrubs it. The mark itself stays after erasure.
With the grant withdrawn, it reads as no longer shared.

**Where.** "Calibration candidate" on `/admin/feedback/{id}` (the page "See
what it's about" opens) marks it, changes the note and takes it off. The
inbox shows the mark and the note in the row, with a "Calibration" filter
(`candidate=yes`).

## Erasure: the report stays, the person goes

Erasing a writer keeps their reports, so the inbox and its counts stay true
(owner, 2026-11-29). `userId` sets null with the user row, which drops the
link but not the words, so first `lib/app/feedback/erasure.ts`, the app's
erasure hook (`lib/app/erasure.ts`), scrubs each report's `message` and
`summary`, the team's `statusNote` (t-117) and `calibrationNote` (t-119), inside the erasure
transaction, replacing with `[removed]`:

- the writer's name, and the parts of it that follow it (a surname alone);
- their email address;
- any email address or phone number at all.

Every other type a registered detector declares, an app's own included, is
dropped before the runner merges overlapping spans (`ignoredEntityTypes`): a
merged span takes its most specific member's type, so a phone number
overlapping a UTR match would otherwise come back as a `UK_UTR` span and be
left in.

It finds them through the privacy registry (`runPrivacyDetectors`, the
`core.rules` and `core.known-values` tiers), so an app's replacement of
either applies. It does not guess at other names (`core.lists`): a customer
the writer named is not the person being erased, and guessing would cut
ordinary words out of what the team reads. A detector that fails, or is not registered at all (the runner would
then find nothing and report nothing), throws, which rolls the erasure back
for the maintenance tick to try again.

**The team's access goes with the writer.** The scrub also withdraws every
grant they gave (`contextAccess` off, dated now): it was theirs to give and
take back, and once they are gone nobody can. A writer who leaves a
workspace keeps their account, so their grant is stored still; the team's
read treats leaving as withdrawal (t-118).

**What it cannot find.** Only the name and address the account holds at the
moment of erasure are known values: a name the writer used before renaming
themselves is not (the platform keeps no history of names), and the
known-values detector skips name parts shorter than three letters, so a
surname like "Li" written alone stays. Emails and phones are found whoever's
they are.

**No report slips in behind it.** `createFeedback` takes the writer's
erasure lock (shared, `lib/privacy/erased-subjects.ts`), which erasure takes
at the start of its transaction, and refuses an account whose erasure has
been asked for (403 `ACCOUNT_BEING_DELETED`). So either the report commits
first and erasure scrubs it, or erasure has started and the report is refused.

Their feedback conversations go by core's cascade on `AiConversation.userId`,
and `conversationId` sets null with them.

No `STALE_WRITERS` entry: that list is for columns core's erasure scrubs, and
only `createFeedback` writes these, so no copy can be put back stale.

**Export:** a writer's reports are in their subject export
(`lib/app/data-export.ts`, section `feedback`). There is no org export entry:
the model has no `orgId`, and a member's feedback to the platform is theirs,
not the workspace's.

**Smoke** against the dev database, as the restricted app role:

```
npx tsx --env-file=.env.local scripts/app/smoke-feedback-erasure.ts
```

It erases a writer, then their workspace, and checks the report outlives
both, scrubbed, while another writer's report that names them is untouched.
