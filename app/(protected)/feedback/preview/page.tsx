/**
 * What the HowDoesThisLand team would see of a note not sent yet (t-118),
 * opened from "Show what they'd see" beside the agreement, before the writer
 * turns it on.
 *
 * A thin shell over `GET /api/v1/feedback/preview`, which builds it with the
 * same code as the team's view. The query is what the note is about, or the
 * writer's feedback conversation, checked here as the route checks it, so a
 * malformed link is the not-found page rather than an error. Under `/feedback`, which `lib/app/protected-routes.ts` protects.
 */
import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth/utils';
import { requireServerData } from '@/lib/api/server-load';
import { FeedbackContextView } from '@/components/app/feedback/feedback-context-view';
import { FEEDBACK_ENDPOINT } from '@/components/app/feedback/schemas';
import { notFound } from 'next/navigation';
import { adminFeedbackContextSchema, feedbackPreviewQuerySchema } from '@/lib/app/feedback/wire';

export const metadata: Metadata = {
  title: 'What the team would see',
  robots: { index: false, follow: false },
};

/** The query keys the preview route takes, passed through as given. */
const PREVIEW_KEYS = ['kind', 'assessmentId', 'rewriteId', 'section', 'item', 'conversationId'];

export default async function FeedbackPreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAuth();
  const given = await searchParams;
  const picked: Record<string, string> = {};
  for (const key of PREVIEW_KEYS) {
    const value = given[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) picked[key] = first;
  }
  // A link this app did not make (a conversation and a kind together, say)
  // names nothing to preview.
  if (!feedbackPreviewQuerySchema.safeParse(picked).success) notFound();
  const query = new URLSearchParams(picked);
  const { data } = await requireServerData<unknown>(
    `${FEEDBACK_ENDPOINT}/preview?${query.toString()}`,
    { notFound: true }
  );
  const answer = adminFeedbackContextSchema.parse(data);

  return (
    <div className="container mx-auto max-w-5xl space-y-6 px-4 py-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">What the team would see</h1>
        <p className="text-muted-foreground">
          If you let the HowDoesThisLand team see what your feedback is about, this is exactly what
          they see, read as it is when they look. Nothing is shared until you turn it on, and you
          can turn it off again in Your feedback.
        </p>
      </header>
      <FeedbackContextView answer={answer} viewer="writer" />
    </div>
  );
}
