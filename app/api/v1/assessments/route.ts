/**
 * The workspace's assessments (t-24, app-plan §4 and §8.2).
 *
 * POST /api/v1/assessments — assess a text, a page or a file.
 * GET  /api/v1/assessments — the workspace's assessments, newest first.
 *
 * Authentication: a browser session, or an API key with the `assess` scope.
 * Everything is the workspace the caller acts in.
 *
 * **POST** body, as JSON (`createAssessmentSchema`): `source` is `{ text }`
 * or `{ url }` (fetched safely, D14). A file is sent as
 * `multipart/form-data` instead (t-80, `readUpload`): a `file` part, and an
 * `options` part holding the JSON body's other fields as JSON
 * (`assessmentUploadOptionsSchema`). A file never goes as base64, which the
 * proxy would cut short. Either takes a `profile` (`quick`, `full` — the
 * default — or a catalogue group) or a `judges` list, `framework`,
 * `version`, `context`, `title`, `wait`, `store`, and `projectId` (t-70): the workspace's project, whose defaults fill what
 * `context` and the profile leave out, and which the review records. A
 * review that calls a judge gives the AI reviewers the saved facts in its
 * reach (t-109) and, in a project, its brief and passages from its
 * background documents (t-75), and answers them as `contextUsed`: the brief,
 * the facts (id and words), the documents used (id and title) and the
 * passages, or `null`. A review in no project has one when it read a fact
 * kept for every review.
 *
 * - Default: stored and queued; 202 with the assessment. Follow it with
 *   `GET …/{id}` or `GET …/{id}/events`. A review that calls judges carries
 *   its `quickScan` (`overall`, `band`, `result`) in the 202 and while it
 *   runs, to show before the judges land (t-77); `null` once final and for
 *   a `quick` review.
 * - `wait: true`: 200 with the result once final, or 202 once the wait bound
 *   (`WAIT_BOUND_MS`) passes; the run carries on.
 * - `store: false`: always synchronous; 200 with the result and `stored:
 *   false`. No text, assessment or judge run is kept: only the cost rows,
 *   marked `ephemeral`.
 *
 * POST errors:
 * - 400 `VALIDATION_ERROR` — the body does not fit the schema (both a profile
 *   and judges; `store: false` with `wait: false`; a malformed URL; a file
 *   in JSON); a multipart body with no file, an unknown part, or one that
 *   cannot be parsed, as one cut short.
 * - 400 `CONTENT_EMPTY` — no text once trimmed.
 * - 400 `CONTEXT_INVALID` — the context names an id the version lacks.
 * - 400 `PROFILE_UNKNOWN` — no such profile or judge, or one switched off.
 * - 400 `PROJECT_FRAMEWORK_MISMATCH` — `framework` names another framework
 *   than the project's.
 * - 401 `UNAUTHORIZED` — no session or key.
 * - 402 `INSUFFICIENT_CREDITS` — the workspace's CopyCredits, less what its
 *   reviews in flight have spent and are yet to spend, do not cover the
 *   review's estimate, or none are left (t-58, `lib/app/usage/budget.ts`).
 *   No judge started, nothing stored or charged. `details`, in whole credits:
 *   `estimateCredits`, `basis`, `balanceCredits`, `heldCredits`,
 *   `remainingCredits`, `usagePage`. A `quick` profile is never refused this
 *   way. A review that runs is charged for what it spent once it ends.
 * - 402 `BUDGET_EXCEEDED` — checked after the credits: the review's estimated cost is more than what is
 *   left of the workspace's monthly AI budget, or none is left (t-49,
 *   `lib/app/usage/budget.ts`). Stored or not; no judge started, nothing
 *   stored, and the per-user cap is not charged. `details`: `estimateUsd`,
 *   `basis`, `remainingUsd`, `inFlightUsd`, `limitUsd`, `usagePage`. A `quick` profile is
 *   never refused this way.
 * - 403 `FORBIDDEN` — an API key without the `assess` scope.
 * - 404 `FRAMEWORK_NOT_FOUND` / `FRAMEWORK_VERSION_NOT_FOUND`.
 * - 404 `PROJECT_NOT_FOUND` — no such project in this workspace.
 * - 409 `PROJECT_ARCHIVED` — the project is archived; restore it first.
 * - 400 `OVERLAY_INVALID` — the project's weighting (t-72) does not fit this
 *   version's bounds, or it declares none; `details.fromProjectOverlay` is true.
 * - 413 `FILE_TOO_LARGE`, 415 `INVALID_FILE_TYPE` — the file (intake); a
 *   multipart body over `MAX_UPLOAD_BODY_BYTES`, refused before it is read.
 * - 422 `TEXT_TOO_LONG` — over 40,000 characters.
 * - 422 `TOO_MANY_PAGES`, `PDF_HAS_NO_TEXT`, `NO_TEXT`, `FILE_UNREADABLE` — the file.
 * - 422 `URL_NOT_ALLOWED`, `FETCH_FAILED`, `FETCH_TIMEOUT` — the page.
 * - 503 `PROJECT_CONTEXT_UNAVAILABLE` — `store: false` only: the project's
 *   background documents could not be searched (the embedding provider);
 *   no judge was called. A stored review is queued again instead (t-75).
 *   `details.costUsd` is what the searches that ran cost.
 * - 409 `PROJECT_CONTEXT_NOT_SET_UP` — `store: false` only: the knowledge
 *   base's embedding setup stops the search (no embedding model, `local_only`
 *   with none local, or a model that does not match the stored documents),
 *   which asking again cannot change; no judge was called. A stored review
 *   is finished `failed` with this `errorCode` (t-75).
 * - 422 `NOT_SCORABLE` — `store: false` only: the framework could not score
 *   the text (a stored run records it as `failed`). `details.costUsd` is what
 *   the judges had already spent.
 * - 429 `RATE_LIMIT_EXCEEDED` — over `AI_ASSESSMENTS_PER_MINUTE` assessments
 *   that call judges, per user (a `quick` profile is not counted).
 * - 429 `WORKSPACE_BUSY` — `store: false` only: the workspace already has
 *   `RUNNING_PER_WORKSPACE` reviews running or queued, stored or not
 *   (t-28). Queued stored reviews count, so a freed place goes to the queue
 *   first. Carries `Retry-After`, `details.limit` and, when it was counted,
 *   `details.running` and `details.waiting` (stored reviews queued or stalled); no judge started, and the per-user cap is not charged
 *   when the workspace is full on arrival. A quick-profile request is never
 *   refused this way.
 *
 * GET query: `page`, `limit` (≤ 100), `status`, `projectId`, `contentType`
 * (a content type id, read from the review's stored context) and `band` (a
 * band's label, as `band` carries it) (t-79). Each item carries `project`,
 * its project's `{ id, name }` or `null`, so a list row reads nothing more.
 * An unknown content type or band matches nothing; it is not refused. GET
 * errors: 400 `VALIDATION_ERROR`, 401 `UNAUTHORIZED`, 403 `FORBIDDEN` (scope).
 */
import type { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { errorResponse, paginatedResponse, successResponse } from '@/lib/api/responses';
import { validateQueryParams, validateRequestBody } from '@/lib/api/validation';
import { createRateLimitResponse } from '@/lib/security/rate-limit';
import { aiAssessmentLimiter } from '@/lib/app/assessments/api/limiter';
import { apiKeyIdOf, assessRoute } from '@/lib/app/assessments/api/route-auth';
import {
  createAssessment,
  holdReviewBudget,
  prepareAssessment,
} from '@/lib/app/assessments/api/service';
import {
  assessmentUploadOptionsSchema,
  createAssessmentSchema,
  listAssessmentsQuerySchema,
  type AssessmentRequest,
} from '@/lib/app/assessments/api/validations';
import { isMultipart, readUpload } from '@/lib/app/intake/upload';
import { listAssessments } from '@/lib/app/assessments/api/views';
import { RUNNING_PER_WORKSPACE } from '@/lib/app/assessments/limits';
import { assertPlaceFree, WorkspaceBusyError } from '@/lib/app/assessments/places';
import { requireOrgId } from '@/lib/tenancy/context';
import { startWaitingReviews } from '@/lib/app/assessments/kick';
import { countingIntakeRefusal } from '@/lib/app/insights/counts';

/** Long enough for a run the response did not wait for to finish under `after()`. */
export const maxDuration = 300;

/** The request as the service takes it: a JSON body, or a file and its options. */
async function bodyOf(request: NextRequest): Promise<AssessmentRequest> {
  if (!isMultipart(request)) return validateRequestBody(request, createAssessmentSchema);
  // A file refused as too large is counted, as one intake refuses is (t-121).
  const { file, options } = await countingIntakeRefusal(() =>
    readUpload(request, assessmentUploadOptionsSchema)
  );
  return { ...options, source: { file } };
}

export const POST = withAuth(async (request: NextRequest, session) => {
  const body = await bodyOf(request);
  // A request refused for its version, context, profile or pasted text spent
  // nothing, so it is not counted; one that gets past them is, before
  // anything is fetched. Only one whose judges resolve to some calls a model.
  const prepared = await prepareAssessment(body);
  let created;
  try {
    if (prepared.judges.length > 0) {
      // A `store: false` run with no place free is refused before it is
      // counted, so a caller retrying a busy workspace keeps its allowance.
      if (body.store === false) await assertPlaceFree(requireOrgId());
      const limit = aiAssessmentLimiter.check(`user:${session.user.id}`);
      if (!limit.success) return createRateLimitResponse(limit);
      // Held only now, so a request refused above holds nothing meanwhile.
      await holdReviewBudget(body, prepared);
    }
    created = await createAssessment(
      body,
      prepared,
      { userId: session.user.id, apiKeyId: apiKeyIdOf(session) },
      { signal: request.signal }
    );
  } catch (err) {
    // An APIError cannot carry a header, and this one needs `Retry-After`.
    if (!(err instanceof WorkspaceBusyError)) throw err;
    // Places are free but stored reviews wait for them: start them, in case
    // their own start was lost (throttled per workspace, `kick.ts`).
    if (err.queueCanStart) startWaitingReviews(requireOrgId());
    return errorResponse(err.message, {
      code: 'WORKSPACE_BUSY',
      status: 429,
      details: { ...err.counts, limit: RUNNING_PER_WORKSPACE },
      headers: { 'Retry-After': String(err.retryAfterSeconds) },
    });
  } finally {
    // The budget it held (t-50), however the request ended: failed, or done
    // (a no-op then).
    await prepared.hold?.release();
  }
  const done = created.kind === 'ephemeral' || created.final;
  return successResponse(created.assessment, undefined, { status: done ? 200 : 202 });
}, assessRoute());

export const GET = withAuth(async (request: NextRequest) => {
  const query = validateQueryParams(request.nextUrl.searchParams, listAssessmentsQuerySchema);
  const { items, total } = await listAssessments(query);
  return paginatedResponse(items, { page: query.page, limit: query.limit, total });
}, assessRoute());
