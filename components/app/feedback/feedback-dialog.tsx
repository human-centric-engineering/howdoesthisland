'use client';

/**
 * The feedback dialog (t-115): `FeedbackForm` in a dialog, opened by the
 * report's "Doesn't land with me" controls (`DoesntLand`).
 *
 * Each open starts a fresh form, so a note sent, or abandoned, is not shown
 * again under the next part of the report.
 */
import { useState, type ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FeedbackForm } from '@/components/app/feedback/feedback-form';
import { FEEDBACK_READER_LINE, type FeedbackAbout } from '@/components/app/feedback/schemas';
import type { FeedbackKindWire } from '@/lib/app/feedback/wire';

export function FeedbackDialog({
  about,
  kind,
  title,
  trigger,
}: {
  about: FeedbackAbout | null;
  kind?: FeedbackKindWire;
  title: string;
  /** The button that opens it. */
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);
  /** A send in flight: closing now would hide whether it was stored. */
  const [sending, setSending] = useState(false);

  const onOpenChange = (next: boolean) => {
    // Escape, the overlay and the X all come through here: none closes it mid-send.
    if (!next && sending) return;
    if (next) setOpened((n) => n + 1);
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      {/* Scrolls on a short screen: a conversation with its summary is tall (t-116). */}
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{FEEDBACK_READER_LINE}</DialogDescription>
        </DialogHeader>
        <FeedbackForm
          key={opened}
          about={about}
          kind={kind}
          idPrefix={`feedback-${opened}`}
          onCancel={() => setOpen(false)}
          onSendingChange={setSending}
        />
      </DialogContent>
    </Dialog>
  );
}
