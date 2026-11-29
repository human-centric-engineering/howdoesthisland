/**
 * Your feedback (t-115): what the writer has sent the HowDoesThisLand team,
 * from every workspace, newest first, with the switch that grants or
 * withdraws the team's access to the review behind each.
 *
 * A thin shell over `GET /api/v1/feedback` (t-114); `FeedbackList` does the
 * writes. Under `/settings`, which core's proxy already protects.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAuth } from '@/lib/auth/utils';
import { requireServerData } from '@/lib/api/server-load';
import { FeedbackList } from '@/components/app/feedback/feedback-list';
import {
  FEEDBACK_ENDPOINT,
  FEEDBACK_PAGE,
  feedbackListSchema,
} from '@/components/app/feedback/schemas';

export const metadata: Metadata = {
  title: 'Your feedback',
  description: 'What you have sent the HowDoesThisLand team',
};

export default async function YourFeedbackPage() {
  await requireAuth();
  const loaded = await requireServerData<unknown>(FEEDBACK_ENDPOINT);
  const reports = feedbackListSchema.parse(loaded.data);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="hd-slug">
          <Link href="/settings" className="hover:underline">
            Settings
          </Link>
        </p>
        <h1 className="text-2xl font-bold">Your feedback</h1>
        <p className="text-muted-foreground">
          What you have sent the HowDoesThisLand team. The team may look at a review only while you
          let them, and you can change that here.{' '}
          <Link href={FEEDBACK_PAGE} className="underline">
            Send more feedback
          </Link>
          .
        </p>
      </div>
      <FeedbackList initialReports={reports} />
    </div>
  );
}
