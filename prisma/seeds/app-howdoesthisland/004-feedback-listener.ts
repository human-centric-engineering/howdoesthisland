import type { Prisma } from '@prisma/client';
import type { SeedUnit } from '@/prisma/runner';
import { PROPOSE_SUMMARY } from '@/lib/app/feedback/summary-capability';

/**
 * Seed the `AiCapability` row of the feedback listener's one tool,
 * `propose_feedback_summary` (t-116, `.context/app/feedback.md`).
 *
 * A capability the dispatcher knows is not a tool until it has an active row,
 * and the listener's platform-agent definition binds it by slug: a reconcile
 * that runs before this seed skips the binding with a warning, and the next
 * one makes it.
 *
 * The code-owned half (`functionDefinition`, `executionType`,
 * `executionHandler`) is re-applied on every run; the presentation half is the
 * admin's, written once. `hashInputs` re-runs it when the definition changes.
 */
const unit: SeedUnit = {
  name: 'app-howdoesthisland/004-feedback-listener',
  // The definition takes its name and its length limit from the wire.
  hashInputs: [
    '../../../lib/app/feedback/summary-capability.ts',
    '../../../lib/app/feedback/wire.ts',
  ],
  async run({ prisma, logger }) {
    const codeOwned = {
      executionType: 'internal' as const,
      executionHandler: 'ProposeFeedbackSummaryCapability',
      // Internal, typed data (the class's own definition), not external input.
      functionDefinition: PROPOSE_SUMMARY as unknown as Prisma.InputJsonValue,
    };
    await prisma.aiCapability.upsert({
      where: { slug: PROPOSE_SUMMARY.name },
      update: { isSystem: true, ...codeOwned },
      create: {
        slug: PROPOSE_SUMMARY.name,
        name: 'Propose a feedback summary',
        description: 'The feedback listener hands the writer a summary to confirm or edit.',
        category: 'howdoesthisland',
        rateLimit: 60,
        isActive: true,
        isSystem: true,
        ...codeOwned,
      },
    });
    logger.info('✅ Seeded the feedback listener’s summary tool');
  },
};

export default unit;
