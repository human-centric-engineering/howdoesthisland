/**
 * App erasure cleanup-hook registrations (GDPR Art. 17).
 *
 * **Fork-owned scaffold** — Sunrise ships this empty and does NOT change it
 * after release, so your edits here merge cleanly on upgrade (the stable
 * contract is this file's export, not its body). Treat it like the other
 * `lib/app/*` seams.
 *
 * Auto-wired: `getErasureCleanupHooks()` (`lib/privacy/erasure-hooks.ts`) calls
 * this once before its first read, in the module graph `eraseUser()` runs in.
 * Add `registerErasureCleanupHook({ name, cleanupExternal?, scrubInTransaction? })`
 * calls for app data the FK cascade cannot reach: object-storage blobs, search
 * documents, and PII left on rows your `ON DELETE SET NULL` tables keep.
 *
 * Must be synchronous — register here, do the async work inside the hook.
 *
 * Full guide + example: .context/privacy/data-erasure.md · CUSTOMIZATION.md §4
 */
import {
  registerErasureCleanupHook,
  registerScrubbedColumns,
  registerStaleWriter,
} from '@/lib/privacy/erasure-hooks';
import { feedbackErasureHook } from '@/lib/app/feedback/erasure';

export function initAppErasureHooks(): void {
  // t-114: feedback reports stay after their writer is erased, with the
  // writer's name and email address scrubbed from what they wrote.
  registerErasureCleanupHook(feedbackErasureHook);
  // t-132 (Sunrise 0.23.0): the columns that scrub rewrites in place, so the
  // stale-writer test holds every other writer of them to a declaration.
  registerScrubbedColumns({
    model: 'FeedbackReport',
    table: 'app_feedback_report',
    columns: ['message', 'summary', 'statusNote', 'calibrationNote'],
  });
  registerStaleWriter({
    file: 'lib/app/feedback/reports.ts',
    model: 'FeedbackReport',
    anchor: 'intent',
    how:
      'Creates a report from what the writer sends: their message, and the summary they ' +
      "confirmed in the conversation. Under erasure's shared lock on the writer, refused once " +
      'their erasure is requested. Its other write sets only the sharing flag.',
  });
  registerStaleWriter({
    file: 'lib/app/feedback/admin.ts',
    model: 'FeedbackReport',
    anchor: 'version',
    how:
      "The inbox's status note and calibration note. Each save carries the version the page " +
      'loaded and is refused with 412 once the report has moved on, checked under the row lock ' +
      'the scrub also takes (`lockedSave`).',
  });
  registerStaleWriter({
    file: 'lib/app/feedback/erasure.ts',
    model: 'FeedbackReport',
    anchor: 'erasure',
    how: 'The scrub itself, inside the erasure transaction.',
  });
}
