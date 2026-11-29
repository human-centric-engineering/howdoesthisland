/**
 * What erasing a writer does to their feedback (t-114, owner 2026-11-29):
 * **the reports stay, the person goes.**
 *
 * `userId` sets null with the user row (the migration's hand-written FK),
 * which drops the link but not what they wrote. So before the row goes, this
 * scrubs the writer's own identifying details from each report's `message`
 * and `summary`: their name (and the parts of it the known-values detector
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

/**
 * Every other type, dropped by the runner BEFORE overlaps merge. A merged span
 * takes its most specific member's type, so a phone number overlapping a UTR
 * match would otherwise come back as a `UK_UTR` span and be left in.
 */
const IGNORED_TYPES = CORE_ENTITY_TYPES.filter((type) => !SCRUBBED_TYPES.has(type));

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
  const { spans, failures } = await runPrivacyDetectors(text, {
    scopeId: 'feedback-erasure',
    knownValues,
    detectorIds: [CORE_RULES_DETECTOR_ID, KNOWN_VALUES_DETECTOR],
    ignoredEntityTypes: IGNORED_TYPES,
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

/** Scrub every report of `userId`'s, inside the erasure transaction. */
export async function scrubFeedbackOf(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string
): Promise<void> {
  const reports = await tx.feedbackReport.findMany({
    where: { userId },
    select: { id: true, message: true, summary: true },
  });
  if (reports.length === 0) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
  const subject = { name: user?.name ?? null, email };
  for (const report of reports) {
    const message = await scrubIdentifyingDetails(report.message, subject);
    const summary =
      report.summary === null ? null : await scrubIdentifyingDetails(report.summary, subject);
    if (message === report.message && summary === report.summary) continue;
    await tx.feedbackReport.update({ where: { id: report.id }, data: { message, summary } });
  }
}

/** Registered from `lib/app/erasure.ts`. */
export const feedbackErasureHook: ErasureCleanupHook = {
  name: 'app.feedback-scrub',
  scrubInTransaction: ({ tx, userId, email }) => scrubFeedbackOf(tx, userId, email),
};
