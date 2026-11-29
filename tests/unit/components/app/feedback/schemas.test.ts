/**
 * Tests: what the feedback components share (t-118): the agreement's label,
 * the preview link, and the body a report is sent with.
 *
 * @see components/app/feedback/schemas.ts
 */
import { describe, expect, it } from 'vitest';

import { contextAccessLabel, feedbackBody, previewHref } from '@/components/app/feedback/schemas';
import { feedbackPreviewQuerySchema } from '@/lib/app/feedback/wire';

describe('contextAccessLabel', () => {
  it.each([
    [{ review: true, conversation: false }, 'The team may see this review and my copy'],
    [{ review: false, conversation: true }, 'The team may see our conversation'],
    [
      { review: true, conversation: true },
      'The team may see this review, my copy and our conversation',
    ],
  ])('says what is shared for %j', (what, label) => {
    expect(contextAccessLabel(what)).toBe(label);
  });
});

describe('previewHref', () => {
  const query = (href: string) => new URL(href, 'http://x').searchParams;

  it('points at the preview page for the conversation alone, which holds what it is about', () => {
    expect(previewHref({ conversationId: 'conv_1' })).toBe(
      '/feedback/preview?conversationId=conv_1'
    );
  });

  it('carries the kind and the part of the review a note is about', () => {
    expect(
      previewHref({
        kind: 'review',
        about: { assessmentId: 'asm_1', section: 'copy', item: 'note-2' },
      })
    ).toBe('/feedback/preview?kind=review&assessmentId=asm_1&section=copy&item=note-2');
  });

  it('carries only the kind for a note about nothing', () => {
    expect(previewHref({ kind: 'bug', about: null })).toBe('/feedback/preview?kind=bug');
  });

  it('names the rewrite only for a rewrite report, as the body it will be sent with does', () => {
    const about = { assessmentId: 'asm_1', rewriteId: 'rw_1' };
    expect(query(previewHref({ kind: 'rewrite', about })).get('rewriteId')).toBe('rw_1');
    expect(query(previewHref({ kind: 'review', about })).has('rewriteId')).toBe(false);
    expect(query(previewHref({ kind: 'praise', about })).has('rewriteId')).toBe(false);
  });

  it('leaves out a part the note does not name', () => {
    const q = query(previewHref({ kind: 'review', about: { assessmentId: 'asm_1' } }));
    expect([...q.keys()]).toEqual(['kind', 'assessmentId']);
  });

  it('escapes what it is given, so an id cannot add a query key', () => {
    const q = query(previewHref({ conversationId: 'a&kind=bug' }));
    expect(q.get('conversationId')).toBe('a&kind=bug');
    expect(q.has('kind')).toBe(false);
  });

  it.each([
    [{ conversationId: 'conv_1' }],
    [{ kind: 'bug' as const, about: null }],
    [
      {
        kind: 'rewrite' as const,
        about: {
          assessmentId: 'asm_1',
          rewriteId: 'rw_1',
          section: 'copy' as const,
          item: 'note-2',
        },
      },
    ],
  ])('builds a query the preview route accepts: %j', (target) => {
    const q = Object.fromEntries(query(previewHref(target)));
    expect(feedbackPreviewQuerySchema.safeParse(q).success).toBe(true);
  });
});

describe('feedbackBody', () => {
  const about = { assessmentId: 'asm_1', section: 'copy' as const, rewriteId: 'rw_1' };

  it('sends the agreement as chosen when the note is about a review', () => {
    expect(
      feedbackBody({ kind: 'review', message: '  Wrong.  ', contextAccess: true }, about)
    ).toEqual({
      kind: 'review',
      message: 'Wrong.',
      assessmentId: 'asm_1',
      section: 'copy',
      contextAccess: true,
    });
  });

  it('sends no agreement for a note about nothing, whatever the draft holds', () => {
    expect(feedbackBody({ kind: 'bug', message: 'Broken.', contextAccess: true }, null)).toEqual({
      kind: 'bug',
      message: 'Broken.',
    });
  });
});
