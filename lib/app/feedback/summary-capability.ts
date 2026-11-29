/**
 * `propose_feedback_summary` (t-116): the feedback listener hands the writer
 * a summary of what they said, to confirm or edit.
 *
 * It stores nothing and calls nothing. The summary rides back to the dialog
 * on the turn's `capability_result` event, and only the writer's
 * confirmation (`POST /api/v1/feedback/conversation/{id}/report`) makes a
 * report. `skipFollowup` ends the turn on the proposal, so proposing costs no
 * second model call: the dialog shows the summary, not a reply about it.
 */
import { z } from 'zod';
import { MAX_FEEDBACK_SUMMARY, PROPOSE_SUMMARY_SLUG } from '@/lib/app/feedback/wire';
import {
  BaseCapability,
  type ProvenanceRedaction,
} from '@/lib/orchestration/capabilities/base-capability';
import type {
  CapabilityFunctionDefinition,
  CapabilityResult,
} from '@/lib/orchestration/capabilities/types';

export const PROPOSE_SUMMARY: CapabilityFunctionDefinition = {
  name: PROPOSE_SUMMARY_SLUG,
  description:
    'Propose a summary of the writer’s feedback for them to confirm or edit. Call it once you know what they mean, or when they want to finish; call it again with their changes.',
  parameters: {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description:
          'Two to four plain sentences, in the writer’s own terms, saying what they told you.',
        minLength: 1,
        maxLength: MAX_FEEDBACK_SUMMARY,
      },
    },
    required: ['summary'],
    additionalProperties: false,
  },
};

const argsSchema = z.strictObject({
  summary: z.string().trim().min(1).max(MAX_FEEDBACK_SUMMARY),
});

type Args = z.infer<typeof argsSchema>;

interface Proposal {
  summary: string;
}

export class ProposeFeedbackSummaryCapability extends BaseCapability<Args, Proposal> {
  readonly slug = PROPOSE_SUMMARY_SLUG;
  readonly functionDefinition = PROPOSE_SUMMARY;
  /** The summary is the writer's words. */
  readonly processesPii = true;
  protected readonly schema = argsSchema;

  execute(args: Args): Promise<CapabilityResult<Proposal>> {
    return Promise.resolve(this.success({ summary: args.summary }, { skipFollowup: true }));
  }

  /** A trace says a summary was proposed, never what it says. */
  redactProvenance(_args: Args, result: CapabilityResult<Proposal>): ProvenanceRedaction {
    return {
      args: { summary: '[the writer’s summary]' },
      resultPreview: JSON.stringify({ proposed: result.success }),
    };
  }
}
