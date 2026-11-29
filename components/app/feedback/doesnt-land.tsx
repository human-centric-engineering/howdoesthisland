'use client';

/**
 * "Doesn't land with me" (t-115): the control beside a part of a review's
 * web report, or a rewrite in its drawer, that opens the feedback dialog
 * about it.
 *
 * A small client island, so `components/app/report/report.tsx` stays a
 * server component. It is keyed on the section's id and the item's own key
 * (`rec-3`, `note-2`, `ethos`, `dim-aud_hook`), never on its rendered
 * position: a section's number shifts when an empty one is left out. The
 * report renders it only in its `web` variant, never in print or a shared
 * link.
 */
import { MessageSquareWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FeedbackDialog } from '@/components/app/feedback/feedback-dialog';
import type { FeedbackAbout } from '@/components/app/feedback/schemas';

export const DOESNT_LAND = 'Doesn’t land with me';

export function DoesntLand({
  about,
  what,
}: {
  about: FeedbackAbout;
  /** What it is about, for a screen reader and the dialog's title: "recommendation 3". */
  what: string;
}) {
  const isRewrite = about.rewriteId !== undefined;
  return (
    <FeedbackDialog
      about={about}
      kind={isRewrite ? 'rewrite' : 'review'}
      title={`Feedback on ${what}`}
      trigger={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-auto px-1.5 py-0.5 font-mono text-[0.65rem] uppercase"
          aria-label={`${DOESNT_LAND}: ${what}`}
          data-print="hide"
          data-feedback-section={about.section}
          data-feedback-item={about.item}
        >
          <MessageSquareWarning className="size-3" aria-hidden="true" />
          {DOESNT_LAND}
        </Button>
      }
    />
  );
}
