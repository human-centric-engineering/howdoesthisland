/**
 * What the HowDoesThisLand team sees, or would see, of one report the writer
 * sent (t-118), opened from "Show what they'd see" in Your feedback.
 *
 * A thin shell over `GET /api/v1/feedback/{id}/context`, which builds it with
 * the same code as the team's view and answers whether or not the writer has
 * agreed yet. Another writer's report is the not-found page. Under
 * `/settings`, which core's proxy protects.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAuth } from '@/lib/auth/utils';
import { requireServerData } from '@/lib/api/server-load';
import { FeedbackContextView } from '@/components/app/feedback/feedback-context-view';
import { FEEDBACK_ENDPOINT, YOUR_FEEDBACK_PAGE } from '@/components/app/feedback/schemas';
import { adminFeedbackContextSchema } from '@/lib/app/feedback/wire';

export const metadata: Metadata = {
  title: 'What the team sees',
  robots: { index: false, follow: false },
};

export default async function SharedFeedbackPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const { id } = await params;
  const { data } = await requireServerData<unknown>(
    `${FEEDBACK_ENDPOINT}/${encodeURIComponent(id)}/context`,
    { notFound: true }
  );
  const answer = adminFeedbackContextSchema.parse(data);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="hd-slug">
          <Link href={YOUR_FEEDBACK_PAGE} className="hover:underline">
            Your feedback
          </Link>
        </p>
        <h1 className="text-2xl font-bold">What the team sees</h1>
        <p className="text-muted-foreground">
          This is exactly what the HowDoesThisLand team sees of this feedback while you let them,
          read as it is when they look. You can turn that on or off in Your feedback.
        </p>
      </div>
      <FeedbackContextView answer={answer} viewer="writer" />
    </div>
  );
}
