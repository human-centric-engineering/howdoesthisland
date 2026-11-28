# Coaching

A review says what is missing: proof from someone like the reader, a cost in
the reader's terms, a reason to act now. Only the writer knows those facts, and
most writers don't know which ones they need until someone asks. Coaching is
the step between a review and a rewrite that asks them (f-coached-rewrite,
Path 2 of the rewrite).

This page covers **a review's gaps** (t-108): the list of missing facts, each
with a question for the writer; and the **saved facts** (t-109): the answers a
writer chooses to keep, with the reach they choose. The conversation that asks
(t-110) and the worked example's exchange (t-112) add their sections as they
land.

## A review's gaps

| Route                               | What it does                                                     |
| ----------------------------------- | ---------------------------------------------------------------- |
| `GET /api/v1/assessments/{id}/gaps` | A finished review's gaps, strongest first, each with a question. |

It takes a browser session or an API key with the `assess` scope. It answers
`{ assessmentId, gaps }`, and each gap is:

| Field      | What it holds                                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | Stable while the review and its latest rewrite stay the same, and what an answer is keyed to: a topic (`customer-proof`), `placeholder-<rewrite id>-p1` (a later rewrite numbers its own from `p1`), `recommendation-4` or `brief-offer`. |
| `missing`  | What is missing, in a few words.                                                                                                                                                                                                          |
| `question` | What to ask the writer, about their own situation, never about the model.                                                                                                                                                                 |
| `why`      | Why it matters, in a sentence.                                                                                                                                                                                                            |
| `found`    | What the review said about it in its own words (a recommendation's issue, a note), strongest first, for the coach to quote. Empty when it said nothing usable.                                                                            |
| `sources`  | Every place in the report that asks for it, by the report's own numbering: a placeholder's rewrite and id, a recommendation's or note's number, a low appeal's id, a brief field.                                                         |

Errors: 404 `NOT_FOUND` for a review not in this workspace (another
workspace's id reads the same), and 409 `ASSESSMENT_NOT_FINISHED` for one still
queued or running, or one that ended with no result (failed, or cancelled).

**No AI call.** The list is computed from what the report shows
(`buildReportView`, read through `loadReport` like every report), the review's
rewrite that finished last, and its project's brief as it is now. It costs
nothing, writes nothing, and reads the same every time. The coach (t-110) rewords the
questions conversationally; this gives it what to ask and in what order.

### Where gaps come from

In order of strength, which is the order of the list (ties keep the report's
own order):

1. **The placeholders of the rewrite that finished last.** Each `[ADD: …]` the
   editor left (`parsePlaceholders`, `lib/app/frameworks/placeholders.ts`) is a
   gap, asked in its own words. The editor has already said it cannot go on without it.
2. **Recommendations whose suggested rewrite leaves a slot**, by impact: high,
   then medium, then low, read as the report reads it (`High` is high). A slot
   is a part in brackets:
   `We [result, with a number] for [a named client like her] last year.` It is
   a fact the reviewer could not supply. A citation (`[1]`), `[sic]` or a link
   is text, not a slot. A recommendation with no slot (cut a superlative,
   shorten a sentence) is a change the rewrite can make alone, so it is not a
   gap.
3. **Notes on weaknesses**, where the weakness needs a fact. A note on polish,
   structure or clarity does not.
4. **Appeals that scored low** (below 40, the model's Weak band) and have no
   gap yet: one gap each, from the appeal's weakest part that needs a fact. A
   gap one low appeal gives counts for the next, so two that share a fact are
   asked it once.
5. **The project's empty brief fields**, last: offer, audience, voice, markets,
   goals. Only for a review in a project.

**One fact, one gap.** Each part of the model that needs a fact maps to one of
a dozen topics (`TOPIC_OF` and `TOPICS` in `lib/app/coaching/gaps.ts`), and a
topic is asked once however many sources point at it. The worked example's
draft has a recommendation and two notes all asking for a customer like Sarah;
they make the one `customer-proof` gap, which lists all three as sources.

A placeholder is its own gap, never merged into a topic. Its label is the
editor's free text, and telling that `a customer like Sarah's` asks for the
same fact as `customer-proof` would take an AI call. The coach can see both
and ask once.

A recommendation with a slot, on a part of the model that has no topic, is
still a gap. It is asked in the review's own words: the suggestion, and what
goes in its brackets.

**At most 15 gaps** (`MAX_GAPS`). The conversation's turn cap bounds what it can
ask anyway.

### What is already known is not asked

A gap the writer has already answered is dropped. For now that means the
project's brief: a filled field drops its own gap, and the audience drops the
`reader` topic (who the reader is), whichever source raised it. A field holding
only spaces counts as empty. A brief that does not parse is read as no project:
nothing is dropped and no brief field is asked for, and a warning is logged.
A saved fact does not drop a gap here: telling that a free-text fact answers
a topic would take an AI call. The coach (t-110) is given both and asks once.

### The model stays private

The questions are the app's own words, written per topic. Text taken from the
review (a recommendation's issue, a note, a placeholder's label) is used only
when it carries none of the model's ids and none of the words in
`MODEL_TERMS` (rubric, weighting).

The ids (`modelVocabulary`) are those of its appeals, dimensions, moves,
levers, red flags, lenses, duties, groups and judges, but only the id-shaped
ones, with an underscore or a digit: `eth_borrowed`, `mv_specific_testimonial`,
`judge_ethos`. An id that is a plain word (`audience`, `move`, `ethos`) is shown
in the report as a name, so it is not private, and banning it would drop a
writer's fact that happens to use the word ("what would move your audience").
`MODEL_TERMS` is kept as short for the same reason: a fact may mention a
product's weight, formula or dimensions. The app's own templates are held to the
wider list (dimensions, weights, formula, levers, judges as well) by their test.

A `found` entry carrying one of those ids or terms is left out. A placeholder
or a recommendation that would have to be asked in such words is not asked at
all. Topics are keyed by the app's own names, never the model's, so a gap's `id`
reveals nothing either.

**When a model changes.** `TOPIC_OF` names the 0.5.x dimensions. A version that
renames one fails `tests/unit/lib/app/coaching/gaps.test.ts`, which checks that
every mapped dimension exists in the newest model file. A new dimension with no
topic gives gaps only through recommendations with slots, in the review's own
words, until it is mapped.

### Why templates, and not an AI call

The task asked for a check on whether stored results and templates are enough,
before reaching for a paid call. They are. The review's own text alone would
not do: issues and notes say what is wrong with the copy ("The results are
claimed, not shown."), not what to ask the writer. The topic questions fill
that gap ("Have you solved this for someone like your reader? Who was it, and
what changed for them, in hours, money or another number?"). On the worked
example's draft they give seven gaps, in order: `reader-moment`,
`customer-proof`, `reader-problem`, `small-ask`, `concrete-change`,
`how-it-works`, `objection`. Between them they ask for each fact the final draft
adds: the Leeds warehouse, Harlow & Finch and its numbers, connecting rather
than replacing, the ERP caveat, and the two-page summary.

## Saved facts

Facts that come out of coaching (a customer's result, a reader's objection,
someone's role) are worth more than one draft. A saved fact is given to every
later review and rewrite in its **reach**, so they do not ask for it again
(`lib/app/coaching/facts.ts`, model `CoachingFact`).

### Reach

The writer sets it, and can change it at any time (owner ruling, 2026-11-28):

| Reach       | On the page   | Which reviews read it                                         |
| ----------- | ------------- | ------------------------------------------------------------- |
| `project`   | This project  | Reviews in the project it is kept in. The default.            |
| `projects`  | Every project | A review in any of the workspace's projects, archived or not. |
| `workspace` | Every review  | Every review in the workspace, in a project or not.           |

A fact saved from a review in no project defaults to `workspace`, so the review
it came from would read it; `project` reach needs a project. Made a project's
own from another project's page, a fact becomes that project's.

**Reach is enforced in the query** (`reachWhere`), never by filtering rows
afterwards: every read, edit and delete names the workspace the guard entered and
the reach of the project or review asking. A fact out of reach, or another
workspace's, reads as not found.

**Deleting a project.** `projectId` is set exactly when the reach is `project`
(the `app_coaching_fact_reach_project` CHECK) and cascades, so the project's
own facts go with it. Where the fact was saved is a second column,
`originProjectId`, SET NULL, so a fact with wider reach outlives the project with
its origin cleared. No trigger is needed. (Projects are archived, not deleted, in
the app today; this is what an org erasure or a future delete does.)

### Saving

Only through `saveFact`, which the coach calls (t-110) once the writer accepts a
fact. There is no public route that creates one. It takes the statement (trimmed,
1 to 500 characters), the project (or none), the reach, and the review whose
coaching gave it, and records who saved it and when. A workspace keeps at most
500 (409 `TOO_MANY_FACTS`); the count is read before the write, so it bounds the
store rather than being exact under a race.

### What reviews do with them

A review's context block carries the facts in reach after the brief and before
the passages, inside the same token budget, and records them on
`contextUsed.facts` with their words as they stood
([projects](./projects.md#context-for-the-ai-reviewers-t-75-d21)). A review in no
project gets a block only when some fact is kept for every review. A rewrite reads
them as they are now, as it reads the brief ([rewrites](./rewrites.md)). The report
counts them and never quotes them ([report](./report.md)).

The comparison verdict (t-88) reads the brief alone, as before; it is not given
facts.

### The routes

All take a browser session or an API key with the `projects` scope.

| Route                                         | Does                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/v1/projects/{id}/facts`             | The facts a review in the project reads: its own, every project's, every review's.       |
| `PATCH /api/v1/projects/{id}/facts/{factId}`  | Change `statement`, `reach`, or both. 400 for neither, an empty one or another reach.    |
| `DELETE /api/v1/projects/{id}/facts/{factId}` | Delete it, for every review that reads it, and from the records of reviews that read it. |

Each fact is `{ id, statement, reach, fromProject: { id, name } | null, source:
'coaching', sourceAssessmentId, savedAt, updatedAt }`. 404 `NOT_FOUND` for a
project not in this workspace, or a fact not in its reach. The project page shows
them in a **Saved facts** card ([projects](./projects.md#the-pages)).

### Privacy

A fact may be about someone outside the workspace. Facts are the workspace's
(`not-personal` in `owner-classification.ts`): they are in the org export
(`facts`), and in the subject export of the person who saved them. Org erasure
deletes them with the org (`orgId` cascades). The saver's FK
(`createdByUserId` → `user`) is hand-written and SET NULL, with a drift probe, as is
the reach CHECK. The table is tenant-owned with the `org_isolation` policy. Facts
reach a model only inside the review's or rewrite's context, so they go through
the LLM privacy layer with it. `STALE_WRITERS` does not apply: erasure scrubs no
column of this table in place.

**Deleting a fact takes it out of the record of what reviews read.** Each
review records the facts it was given, words and all (`contextUsed.facts`), so
`deleteFact` also removes the fact from those records, in the same
transaction: the API's `contextUsed`, the org export and a re-driven run then
read it nowhere. What a reviewer or the editor wrote (a note, a
recommendation, a rewritten draft) may quote it in its own words, and that
text is not changed.
An **edit** does not: older reviews keep the words they were given, which is
what they read. To take a fact's words out of older reviews, delete it. The
one gap: a review gathering its context at the moment of the delete may still
store it. Only `deleteFact` scrubs. Projects are archived, not deleted, today;
a path that ever deletes a project must scrub the facts its CASCADE removes
from its reviews' records the same way, since those reviews are kept.

**Who can read a fact's words.** The fact routes take the `projects` scope.
A review's `contextUsed` also carries the words of the facts it read, as it
carries the brief's words and the passages, so a key with the `assess` or
`reports` scope that reads the review reads them too. That is deliberate: the
caller asked for, or may read, the review those facts shaped.

**Where a fact came from is one place.** `saveFact` given a source review
refuses (400) a project that is not that review's: a fact from a review in no
project is saved in none.

**Facts are outside the retention window on purpose.** They are a store the
workspace keeps for its later reviews, as its projects are, not content that
ages out with the reviews it came from. They last until someone deletes them,
or the workspace is erased.

## Tests

- `tests/unit/lib/app/coaching/gaps.test.ts`: the worked example's gaps and
  their order, each source on its own, the brief dropping what it answers, the
  cap, and the vocabulary scan. The scan's list of forbidden words is built
  from the raw model file, not from `modelVocabulary()`, so a kind of id the
  code missed would fail it.
- `tests/unit/lib/app/coaching/service.test.ts`: the workspace scoping, the 409s,
  the rewrite that finished last, and the brief.
- `tests/unit/app/api/v1/assessments/gaps.test.ts`: the route's guard (session,
  `assess` key, membership) and its refusals.
- `tests/unit/lib/app/coaching/facts.test.ts`: reach, saving, editing and
  deleting, against a stateful fake (`fake-facts.ts`) that evaluates the query over
  facts in two workspaces and every reach, and refuses a row the CHECK would.
- `tests/unit/app/api/v1/projects/facts-routes.test.ts`: the routes' guard,
  validation, 404s and registry entries.
- `tests/unit/lib/app/assessments/run.test.ts` ("saved facts, by their reach"): a
  stubbed run in each of two projects and in none, as a fact's reach widens.
- `tests/unit/lib/app/rewrites/service.test.ts`: a rewrite reads a fact edited
  after its review, and not one deleted.
- `tests/unit/components/app/projects/project-facts.test.tsx`: the card.
