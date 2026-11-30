import { redirect } from 'next/navigation';

import { ADMIN_INSIGHTS_PATH } from '@/lib/app/insights/wire';

/**
 * `/admin/insights/workspaces` (t-124): no page of its own. Workspaces are
 * chosen from the picker on Insights, so this segment of the drill-down's
 * breadcrumb leads there.
 */
export default function InsightsWorkspacesPage(): never {
  redirect(ADMIN_INSIGHTS_PATH);
}
