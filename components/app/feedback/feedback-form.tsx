'use client';

/**
 * The one feedback form (t-115, `.context/app/feedback.md`): the writer
 * picks what it is about, writes their note, and, when it is about a review,
 * says whether the HowDoesThisLand team may look at that review. It sends
 * `POST /api/v1/feedback`.
 *
 * Shown in the dialog a report's "Doesn't land with me" control opens, and on
 * the Feedback page the app nav links to, which attaches no review.
 *
 * **The team's access is off unless the writer turns it on** (t-118), and sent
 * as chosen: the review and the writer's copy are theirs, and the team sees
 * them only with their say-so, after "Show what they'd see" if they want. They
 * can withdraw it, or grant it later, from Your feedback.
 */
import { useState } from 'react';
import Link from 'next/link';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { useSaveFailure } from '@/lib/hooks/use-save-failure';
import { WORDS } from '@/lib/app/reports/words';
import {
  FEEDBACK_KINDS,
  MAX_FEEDBACK_MESSAGE,
  type FeedbackKindWire,
} from '@/lib/app/feedback/wire';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FieldHelp } from '@/components/ui/field-help';
import { FormError, SaveError } from '@/components/forms/form-error';
import { FeedbackConversation } from '@/components/app/feedback/feedback-conversation';
import {
  FEEDBACK_ENDPOINT,
  KIND_LABEL,
  SHOW_WHAT_THEY_SEE,
  YOUR_FEEDBACK_PAGE,
  contextAccessLabel,
  feedbackBody,
  kindsFor,
  previewHref,
  type FeedbackAbout,
} from '@/components/app/feedback/schemas';

const feedbackFormSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  message: z
    .string()
    .trim()
    .min(1, 'Say what you think')
    .max(MAX_FEEDBACK_MESSAGE, `Keep it under ${MAX_FEEDBACK_MESSAGE} characters`),
  contextAccess: z.boolean(),
});

type FeedbackFormInput = z.infer<typeof feedbackFormSchema>;

const SERVER_FIELDS: Partial<Record<string, keyof FeedbackFormInput>> = {
  kind: 'kind',
  message: 'message',
  contextAccess: 'contextAccess',
};

export function FeedbackForm({
  about = null,
  kind,
  idPrefix = 'feedback',
  onSent,
  onCancel,
  onSendingChange,
}: {
  /** The review, and the part of it, the report is about; none from the Feedback page. */
  about?: FeedbackAbout | null;
  /** The kind it starts on: the way in presets it. Must be one `kindsFor(about)` offers. */
  kind?: FeedbackKindWire;
  /** Prefixes the fields' ids, so two forms on a page do not share them. */
  idPrefix?: string;
  /** Called once the report is stored. */
  onSent?: () => void;
  /** Shown as Cancel when given: the dialog's way out. */
  onCancel?: () => void;
  /**
   * Told when a send starts and ends, so the dialog can refuse to close
   * mid-send: closed then, the writer never sees it was stored, and sends it
   * again.
   */
  onSendingChange?: (sending: boolean) => void;
}) {
  const kinds = kindsFor(about);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  /** The form's answers, once the writer chose to talk them through (t-116). */
  const [talking, setTalking] = useState<FeedbackFormInput | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    watch,
    formState: { errors },
  } = useForm<FeedbackFormInput>({
    resolver: zodResolver(feedbackFormSchema),
    mode: 'onTouched',
    defaultValues: {
      kind: kind && kinds.includes(kind) ? kind : kinds[0],
      message: '',
      contextAccess: false,
    },
  });
  // The kind chosen now, so the agreement's help and preview match it.
  const watchedKind = watch('kind');
  const save = useSaveFailure({
    fallback: 'Your feedback could not be sent. Try again in a moment.',
    fields: SERVER_FIELDS,
    setError,
  });

  const sending = (on: boolean) => {
    setIsSending(on);
    onSendingChange?.(on);
  };

  const onSubmit = async (data: FeedbackFormInput) => {
    sending(true);
    try {
      await apiClient.post<unknown>(FEEDBACK_ENDPOINT, { body: feedbackBody(data, about) });
    } catch (err) {
      save.report(err);
      sending(false);
      return;
    }
    // Stored from here: nothing below may read as a failed send, or sending
    // again would make a second report.
    sending(false);
    setSent(true);
    onSent?.();
  };

  if (sent) {
    return (
      <div className="space-y-4" role="status">
        <p>Thank you. The HowDoesThisLand team will read it.</p>
        <p className="text-muted-foreground text-sm">
          You can see what you have sent, and change whether the team may see what it is about, in{' '}
          <Link href={YOUR_FEEDBACK_PAGE} className="underline">
            Your feedback
          </Link>
          .
        </p>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Close
          </Button>
        ) : (
          // On the Feedback page there is no dialog to close: the form comes back, empty.
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset();
              setTalking(null);
              setSent(false);
            }}
          >
            Send more feedback
          </Button>
        )}
      </div>
    );
  }

  if (talking) {
    return (
      <FeedbackConversation
        draft={talking}
        about={about}
        idPrefix={idPrefix}
        onSendingChange={onSendingChange}
        onBack={() => setTalking(null)}
        onSent={() => {
          setSent(true);
          onSent?.();
        }}
      />
    );
  }

  const messageId = `${idPrefix}-message`;
  const accessId = `${idPrefix}-review-access`;

  return (
    <form
      method="post"
      noValidate
      onSubmit={save.submit(handleSubmit(onSubmit, save.invalid))}
      className="space-y-5"
    >
      {/* Not disabled as a whole: its help stays open to the writer mid-send. */}
      <fieldset className="space-y-2">
        <legend className="mb-2 flex items-center gap-1 text-sm font-medium">
          What is it about?
          <FieldHelp title="What it is about" ariaLabel="About what it is about">
            {about ? (
              <p>
                Whichever you pick, the team sees which {WORDS.review} and which part of it you sent
                this from.
                {about.rewriteId
                  ? ' Only “This rewrite got it wrong” also names the rewrite you were reading.'
                  : ''}{' '}
                Pick what fits best: it is how the team sorts what comes in.
              </p>
            ) : (
              <p>
                Pick what fits best: it is how the team sorts what comes in. To say a {WORDS.review}{' '}
                doesn&rsquo;t land, use &ldquo;Doesn&rsquo;t land with me&rdquo; on its report, so
                the team knows which part you mean.
              </p>
            )}
          </FieldHelp>
        </legend>
        {kinds.map((k) => (
          <div key={k} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              id={`${idPrefix}-kind-${k}`}
              value={k}
              disabled={isSending}
              {...register('kind')}
            />
            <label htmlFor={`${idPrefix}-kind-${k}`}>{KIND_LABEL[k]}</label>
          </div>
        ))}
        <FormError message={errors.kind?.message} />
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <Label htmlFor={messageId}>Your note</Label>
          <FieldHelp title="Your note" ariaLabel="About your note">
            <p>
              What you think, in your own words, up to{' '}
              {MAX_FEEDBACK_MESSAGE.toLocaleString('en-GB')} characters. The HowDoesThisLand team
              reads it, and it is kept even if you later delete your account, with your name and
              contact details taken out.
            </p>
          </FieldHelp>
        </div>
        <Textarea
          id={messageId}
          rows={5}
          maxLength={MAX_FEEDBACK_MESSAGE}
          disabled={isSending}
          aria-invalid={errors.message ? true : undefined}
          {...register('message')}
        />
        <FormError message={errors.message?.message} />
      </div>

      {about ? (
        <div className="flex items-center gap-2">
          <Controller
            control={control}
            name="contextAccess"
            render={({ field }) => (
              <Checkbox
                id={accessId}
                checked={field.value}
                onCheckedChange={(on) => field.onChange(on === true)}
                onBlur={field.onBlur}
                disabled={isSending}
              />
            )}
          />
          <Label htmlFor={accessId} className="font-normal">
            {contextAccessLabel({ review: true, conversation: false })}
          </Label>
          {/* Beside the label, not in it: pressing the help must not change the checkbox. */}
          <FieldHelp title="Letting the team see this review" ariaLabel="About the team’s access">
            <p>
              On, the HowDoesThisLand team may see this review, your copy and its report
              {watchedKind === 'rewrite' ? ', and the rewrite' : ''}, to understand what you mean.
              Off, they read your note and nothing else.
            </p>
            <p className="mt-2">
              It is off unless you turn it on. You can withdraw it, or grant it later, in Your
              feedback under Settings.
            </p>
          </FieldHelp>
          <a
            href={previewHref({ kind: watchedKind, about })}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary ml-auto text-sm underline-offset-4 hover:underline"
          >
            {SHOW_WHAT_THEY_SEE}
          </a>
        </div>
      ) : null}

      <SaveError failure={save.failure} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" disabled={isSending} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <FieldHelp title="Talking it through" ariaLabel="About talking it through">
          <p>
            A short conversation about your note: a listener asks two or three questions, then
            writes a summary for you to confirm or change. The team reads the summary beside your
            note. You can send the note as you wrote it at any point.
          </p>
        </FieldHelp>
        <Button
          type="button"
          variant="outline"
          disabled={isSending}
          // Through `save.submit`, as Send is: a press clears the last failure first.
          onClick={save.submit(handleSubmit((data) => setTalking(data), save.invalid))}
        >
          Talk it through first
        </Button>
        <Button type="submit" disabled={isSending}>
          {isSending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Sending…
            </>
          ) : (
            'Send'
          )}
        </Button>
      </div>
    </form>
  );
}
