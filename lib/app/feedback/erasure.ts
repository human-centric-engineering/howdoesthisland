/**
 * What erasing a writer does to their feedback (t-114, owner 2026-11-29):
 * **the reports stay, the person goes.**
 *
 * `userId` sets null with the user row (the migration's hand-written FK),
 * which drops the link but not what they wrote. So before the row goes, this
 * scrubs the writer's own identifying details from each report's `message`
 * and `summary`, and the team's `statusNote` (t-117) and `calibrationNote` (t-119): their name (and the parts of it the known-values detector
 * finds after it, a surname alone), their email address, and any email
 * address or phone number at all. Each becomes {@link REMOVED}. The kind,
 * section, item, status and dates stay, so the inbox and its counts stay
 * true.
 *
 * **Why only those.** Erasure is about the subject, and their name and
 * address are what we know about them at this moment. A customer or colleague
 * a writer named in feedback is not the person being erased. Guessing at
 * names from word lists (`core.lists`) would also cut ordinary words out of
 * what the team reads. Emails and phones are scrubbed whoever's they are:
 * they identify someone on sight.
 *
 * **Detection goes through the privacy registry** (`runPrivacyDetectors`,
 * the rules and known-values tiers), never a detector module directly, so an
 * app's replacement of either applies here too. A detector that fails throws,
 * which rolls the whole erasure back; the maintenance tick runs it again. A
 * scrub that went ahead without its detectors would keep the name.
 *
 * Their conversations go by core's cascade on `AiConversation.userId`, and the
 * reports' `conversationId` sets null with them.
 */
import type { Prisma } from '@prisma/client';
import { CORE_RULES_DETECTOR_ID } from '@/lib/privacy/adapters/core-defaults';
import { getPrivacyAdapters } from '@/lib/privacy/adapters/registry';
import { runPrivacyDetectors } from '@/lib/privacy/adapters/run';
import { CORE_ENTITY_TYPES, type KnownValue } from '@/lib/privacy/adapters/types';
import type { ErasureCleanupHook } from '@/lib/privacy/erasure-hooks';

/** What a scrubbed detail is replaced with. */
export const REMOVED = '[removed]';

/**
 * The known-values tier's id. Not imported: only the registry may import a
 * detector module (`registry-only.test.ts`). The erasure test fails if this
 * stops naming the detector that finds the writer's name.
 */
export const KNOWN_VALUES_DETECTOR = 'core.known-values';

/** The span types replaced. A type the detectors find outside these is left. */
const SCRUBBED_TYPES: ReadonlySet<string> = new Set(['PERSON', 'EMAIL', 'PHONE']);

/** The detectors the scrub runs, by id (or the app detector that replaced one). */
const SCRUB_DETECTORS = [CORE_RULES_DETECTOR_ID, KNOWN_VALUES_DETECTOR] as const;

/**
 * What the scrub asks the runner for, read from the registry each time.
 *
 * - **Every type it does not replace is ignored**, so the runner drops those
 *   spans BEFORE overlaps merge. A merged span takes its most specific
 *   member's type, so a phone number overlapping a UTR match, or a name
 *   inside an app detector's own type, would otherwise come back as that type
 *   and be left in. Read from what the registered detectors declare, not
 *   core's list alone: an app's replacement may report types of its own.
 * - **Each detector must be there.** The runner runs only what is registered,
 *   so a missing one would find nothing and report no failure, and the scrub
 *   would keep the name. Throws instead, which rolls the erasure back.
 */
function scrubRun(): { ignoredEntityTypes: string[] } {
  const { detectors } = getPrivacyAdapters();
  for (const id of SCRUB_DETECTORS) {
    if (!detectors.some((d) => d.id === id || d.replacesCore === id)) {
      throw new Error(
        `Feedback scrub has no ${id} detector registered; erasure is rolled back rather than keep the writer's name`
      );
    }
  }
  const declared = new Set<string>([
    ...CORE_ENTITY_TYPES,
    ...detectors.flatMap((d) => d.entityTypes),
  ]);
  return { ignoredEntityTypes: [...declared].filter((type) => !SCRUBBED_TYPES.has(type)) };
}

/**
 * `text` with the subject's name and email address, and every email address
 * and phone number, replaced by {@link REMOVED}. Throws if a detector failed.
 */
export async function scrubIdentifyingDetails(
  text: string,
  subject: { name: string | null; email: string }
): Promise<string> {
  const knownValues: KnownValue[] = [{ type: 'EMAIL', value: subject.email }];
  if (subject.name?.trim()) knownValues.push({ type: 'PERSON', value: subject.name.trim() });
  const { ignoredEntityTypes } = scrubRun();
  const { spans, failures } = await runPrivacyDetectors(text, {
    scopeId: 'feedback-erasure',
    knownValues,
    detectorIds: [...SCRUB_DETECTORS],
    ignoredEntityTypes,
  });
  if (failures.length > 0) {
    throw new Error(
      `Feedback scrub could not run its detectors (${failures
        .map((f) => `${f.adapterId}: ${f.reason}`)
        .join(', ')}); erasure is rolled back to be tried again`
    );
  }
  // Merged and sorted by start, so replacing from the end keeps the earlier
  // indexes true.
  let out = text;
  for (const span of [...spans].reverse()) {
    if (!SCRUBBED_TYPES.has(span.type)) continue;
    out = out.slice(0, span.start) + REMOVED + out.slice(span.end);
  }
  return out;
}

/**
 * Scrub every report of `userId`'s, inside the erasure transaction, and
 * withdraw the team's access each gave (t-118: to the review, its copy and the
 * conversation). The grant was the writer's to give
 * and to take back; once they are gone nobody can, so it goes with them.
 */
export async function scrubFeedbackOf(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string
): Promise<void> {
  // Lock the rows before reading them (t-117). The inbox's status change
  // locks a report and checks its version before writing the note
  // (`lib/app/feedback/admin.ts`); locking here first orders the two, so the
  // scrub never writes over a note saved after it read, and a page loaded
  // before the scrub is refused (412).
  await tx.$queryRaw`SELECT id FROM app_feedback_report WHERE "userId" = ${userId} FOR NO KEY UPDATE`;
  const reports = await tx.feedbackReport.findMany({
    where: { userId },
    select: {
      id: true,
      message: true,
      summary: true,
      statusNote: true,
      calibrationNote: true,
      contextAccess: true,
    },
  });
  if (reports.length === 0) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
  const subject = { name: user?.name ?? null, email };
  for (const report of reports) {
    const message = await scrubIdentifyingDetails(report.message, subject);
    const summary =
      report.summary === null ? null : await scrubIdentifyingDetails(report.summary, subject);
    // The team's note on it (t-117) may name the writer too.
    const statusNote =
      report.statusNote === null ? null : await scrubIdentifyingDetails(report.statusNote, subject);
    // And its note on what the judges should have said (t-119). The mark
    // itself stays: it holds nothing of the writer's, and with the grant
    // withdrawn below it reads as no longer shared.
    const calibrationNote =
      report.calibrationNote === null
        ? null
        : await scrubIdentifyingDetails(report.calibrationNote, subject);
    const scrubbed =
      message !== report.message ||
      summary !== report.summary ||
      statusNote !== report.statusNote ||
      calibrationNote !== report.calibrationNote;
    if (!scrubbed && !report.contextAccess) continue;
    await tx.feedbackReport.update({
      where: { id: report.id },
      data: {
        message,
        summary,
        statusNote,
        calibrationNote,
        ...(report.contextAccess
          ? { contextAccess: false, contextAccessChangedAt: new Date() }
          : {}),
      },
    });
  }
}

/** Registered from `lib/app/erasure.ts`. */
export const feedbackErasureHook: ErasureCleanupHook = {
  name: 'app.feedback-scrub',
  scrubInTransaction: ({ tx, userId, email }) => scrubFeedbackOf(tx, userId, email),
};
