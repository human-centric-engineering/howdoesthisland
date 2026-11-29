/**
 * Tests: what a feedback conversation is about, as its context holds it, and
 * the listener's summary tool (t-116).
 *
 * @see lib/app/feedback/conversation.ts
 * @see lib/app/feedback/summary-capability.ts
 */
import { describe, expect, it } from 'vitest';
import {
  decodeAbout,
  describeAbout,
  encodeAbout,
  feedbackDraftContext,
} from '@/lib/app/feedback/conversation';
import { ProposeFeedbackSummaryCapability } from '@/lib/app/feedback/summary-capability';
import { MAX_FEEDBACK_SUMMARY, PROPOSE_SUMMARY_SLUG } from '@/lib/app/feedback/wire';

describe('what the note is about', () => {
  it('keeps the report’s fields but never the note, review access or a field left out', () => {
    const contextId = encodeAbout({
      kind: 'rewrite',
      message: 'The rewrite lost my voice.',
      assessmentId: 'as-1',
      rewriteId: 'rw-1',
      contextAccess: true,
    });

    expect(JSON.parse(contextId)).toEqual({
      kind: 'rewrite',
      assessmentId: 'as-1',
      rewriteId: 'rw-1',
    });
    expect(contextId).not.toContain('voice');
    expect(decodeAbout(contextId)).toEqual({
      kind: 'rewrite',
      assessmentId: 'as-1',
      rewriteId: 'rw-1',
    });
  });

  it.each([
    ['none', null],
    ['not JSON', 'kind=review'],
    ['an unknown kind', '{"kind":"rant"}'],
    ['a stray field', '{"kind":"bug","message":"hi"}'],
    ['a malformed item', '{"kind":"review","assessmentId":"a","item":"Rec 3!"}'],
  ])('reads a context that is %s as no draft', (_what, contextId) => {
    expect(decodeAbout(contextId)).toBeNull();
  });

  it('tells the listener the kind and the part of the review, never ids', async () => {
    const text = await feedbackDraftContext(
      encodeAbout({
        kind: 'review',
        message: 'x',
        assessmentId: 'as-secret-id',
        section: 'recommendations',
        item: 'rec-3',
      })
    );

    expect(text).toBe(
      [
        'What the note is: the review doesn’t land with them.',
        'It is about one of the writer’s reviews.',
        'The part of the review it was sent from: the recommendations section, item rec-3.',
      ].join('\n')
    );
    expect(text).not.toContain('as-secret-id');
  });

  it('names the rewrite as well when there is one', () => {
    expect(describeAbout({ kind: 'rewrite', assessmentId: 'a', rewriteId: 'r' })).toContain(
      'a rewrite of their writing made from it'
    );
  });

  it('reads a note about nothing in particular as about the app', async () => {
    expect(describeAbout({ kind: 'request' })).toBe(
      'What the note is: something they want the app to do.'
    );
    expect(await feedbackDraftContext('not a draft')).toBe(
      'The writer’s note is about the app in general.'
    );
  });
});

describe('propose_feedback_summary', () => {
  const tool = new ProposeFeedbackSummaryCapability();

  it('answers the summary and ends the turn there, so proposing costs no second model call', async () => {
    const args = tool.validate({ summary: '  The verdict should allow for a regulator.  ' });

    const result = await tool.execute(args);

    expect(result).toEqual({
      success: true,
      data: { summary: 'The verdict should allow for a regulator.' },
      skipFollowup: true,
    });
    expect(tool.slug).toBe(PROPOSE_SUMMARY_SLUG);
    expect(tool.functionDefinition.name).toBe(PROPOSE_SUMMARY_SLUG);
  });

  it.each([
    ['empty', { summary: ' ' }],
    ['too long', { summary: 'x'.repeat(MAX_FEEDBACK_SUMMARY + 1) }],
    ['with a stray field', { summary: 'ok', contextAccess: true }],
  ])('refuses a summary that is %s', (_what, args) => {
    expect(() => tool.validate(args)).toThrow();
  });

  it('declares that it handles the writer’s words, and keeps them out of a trace', async () => {
    const args = tool.validate({ summary: 'My reader is a regulator.' });
    const result = await tool.execute(args);

    expect(tool.processesPii).toBe(true);
    const trace = tool.redactProvenance(args, result);
    expect(JSON.stringify(trace)).not.toContain('regulator');
    expect(JSON.parse(trace.resultPreview)).toEqual({ proposed: true });
  });
});
