/**
 * `/feedback` (t-115): the app nav's Feedback entry. The feedback form with
 * no review attached, for requests, ideas and bugs; a review's own feedback
 * is sent from its report ("Doesn't land with me").
 *
 * The nav holds links only (`lib/app/protected-nav.ts`), so the entry is a
 * page rather than a dialog opened in place. Protected by the proxy through
 * `lib/app/protected-routes.ts`; an expired session is cleared here.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { getServerSession } from '@/lib/auth/utils';
import { clearInvalidSession } from '@/lib/auth/clear-session';
import { FeedbackForm } from '@/components/app/feedback/feedback-form';
import {
  FEEDBACK_PAGE,
  FEEDBACK_READER_LINE,
  YOUR_FEEDBACK_PAGE,
} from '@/components/app/feedback/schemas';

export const metadata: Metadata = {
  title: 'Feedback',
  description: 'Tell the HowDoesThisLand team what you want, what broke, or what worked',
};

export default async function FeedbackPage() {
  const session = await getServerSession();
  if (!session) clearInvalidSession(FEEDBACK_PAGE);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Feedback</h1>
        <p className="text-muted-foreground">
          A request, an idea, or something that broke. {FEEDBACK_READER_LINE}
        </p>
        <p className="text-muted-foreground text-sm">
          About a review? Use &ldquo;Doesn&rsquo;t land with me&rdquo; on its report, so the team
          knows which part you mean. What you have sent is in{' '}
          <Link href={YOUR_FEEDBACK_PAGE} className="underline">
            Your feedback
          </Link>
          .
        </p>
      </div>
      <FeedbackForm idPrefix="feedback-page" />
    </div>
  );
}
