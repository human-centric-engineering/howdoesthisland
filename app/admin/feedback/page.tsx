import type { Metadata } from 'next';

import { FeedbackPanel } from '@/components/app/admin/feedback/feedback-panel';
import {
  filterHref,
  filtersFrom,
  type SearchParams,
} from '@/components/app/admin/feedback/filters';
import { FieldHelp } from '@/components/ui/field-help';
import { requireServerData } from '@/lib/api/server-load';
import { ADMIN_FEEDBACK_ENDPOINT, adminFeedbackListSchema } from '@/lib/app/feedback/wire';

export const metadata: Metadata = {
  title: 'Feedback',
  description: 'What writers told the HowDoesThisLand team: filter reports and move their status.',
};

/**
 * Admin — the feedback inbox (t-117).
 *
 * Thin server shell over `GET /api/v1/admin/feedback`. Platform admins only,
 * as the routes are: the page is in no org tier. A failed load throws to the
 * admin error boundary rather than rendering an empty inbox.
 */
export default async function FeedbackInboxPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const filters = filtersFrom(await searchParams);
  const href = filterHref(ADMIN_FEEDBACK_ENDPOINT, filters);
  const { data } = await requireServerData<unknown>(href);
  const list = adminFeedbackListSchema.parse(data);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">
          Feedback{' '}
          <FieldHelp title="What is in the inbox?">
            <p>
              Every report writers sent the team: from &ldquo;Doesn&rsquo;t land with me&rdquo; on a
              review or a rewrite, and from the Feedback page. A report sent after a short
              conversation carries the summary the writer confirmed.
            </p>
            <p className="mt-2">
              The review, the copy and the conversation behind a report are never shown in this
              list. The writer&rsquo;s agreement says whether they let the team see them, and
              &ldquo;See what it&rsquo;s about&rdquo; opens them while it stands.
            </p>
          </FieldHelp>
        </h1>
        <p className="text-muted-foreground text-sm">
          Read what writers told us, filter it, and move each report from new to triaged, then
          actioned or won&rsquo;t do.
        </p>
      </header>

      {/* Keyed by the filters, so new ones start the panel afresh. */}
      <FeedbackPanel key={href} initial={list} filters={filters} />
    </div>
  );
}
