/**
 * Your feedback (t-115): what the writer has sent the HowDoesThisLand team,
 * from every workspace, newest first, with the switch that grants or
 * withdraws the team's access to what each is about (t-118).
 *
 * A thin shell over `GET /api/v1/feedback` (t-114); `FeedbackList` does the
 * writes. Under `/settings`, which core's proxy already protects.
 *
 * In a multi-workspace install it also reads the writer's workspaces
 * (`GET /api/v1/orgs`), as the API-keys page does: a review opens only in its
 * own workspace, so the list links to one only there and otherwise names the
 * workspace to switch to. A read that fails links to every review, as a
 * single-workspace install does.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAuth } from '@/lib/auth/utils';
import { API } from '@/lib/api/endpoints';
import { loadServerData, requireServerData } from '@/lib/api/server-load';
import { isMultiTenant } from '@/lib/tenancy/context';
import { workspaceListSchema } from '@/components/app/workspaces/schemas';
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
  const [loaded, orgs] = await Promise.all([
    requireServerData<unknown>(FEEDBACK_ENDPOINT),
    isMultiTenant() ? loadServerData<unknown>(API.ORGS.LIST) : null,
  ]);
  const reports = feedbackListSchema.parse(loaded.data);
  const parsedOrgs = orgs?.ok ? workspaceListSchema.safeParse(orgs.data) : null;
  const workspaces = parsedOrgs?.success ? parsedOrgs.data.orgs : null;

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
          What you have sent the HowDoesThisLand team. The team sees what your feedback is about
          (the review, your copy and the conversation) only while you let them, and you can change
          that here.{' '}
          <Link href={FEEDBACK_PAGE} className="underline">
            Send more feedback
          </Link>
          .
        </p>
      </div>
      <FeedbackList initialReports={reports} workspaces={workspaces} />
    </div>
  );
}
