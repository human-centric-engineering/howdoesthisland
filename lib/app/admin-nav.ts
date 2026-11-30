/**
 * App admin-sidebar nav registrations.
 *
 * **Fork-owned scaffold** — Sunrise ships this empty and does NOT change it
 * after release, so your edits here merge cleanly on upgrade (the stable
 * contract is this file's export, not its body). Treat it like the landing
 * page: a starting point you're expected to modify.
 *
 * Auto-wired: `components/admin/admin-sidebar.tsx` calls this once at module
 * load (client runtime). Add `registerNavSection({ … })` calls. Keep this file
 * client-safe — registrar + icon imports only, no server code — and use a
 * `title` distinct from the core sections.
 *
 * Full guide + example: CUSTOMIZATION.md §4 · lib/admin-nav/registry.ts
 */
import { ChartColumnIncreasing, Coins, Inbox, QrCode, Scale } from 'lucide-react';
import { ADMIN_CODES_PATH } from '@/lib/app/credits/codes/wire';
import { ADMIN_CREDITS_PATH } from '@/lib/app/credits/wire';
import { ADMIN_FEEDBACK_PATH } from '@/lib/app/feedback/wire';
import { ADMIN_INSIGHTS_PATH } from '@/lib/app/insights/wire';
import { registerNavSection } from '@/lib/admin-nav/registry';

export function initAppNav(): void {
  registerNavSection({
    title: 'HowDoesThisLand',
    items: [
      {
        // t-38: platform admins only (no `tier`), as the page and its routes are.
        href: '/admin/frameworks',
        label: 'Frameworks',
        icon: Scale,
        description: 'Framework versions and their calibration runs',
      },
      {
        // t-57: platform admins only (no `tier`), as the page and its routes are.
        href: ADMIN_CREDITS_PATH,
        label: 'CopyCredits',
        icon: Coins,
        description: 'Each workspace’s credits, and granting or adjusting them',
      },
      {
        // t-59: platform admins only (no `tier`), as the page and its routes are.
        href: ADMIN_CODES_PATH,
        label: 'Review codes',
        icon: QrCode,
        description: 'Free review codes and their QR cards: make, list and revoke them',
      },
      {
        // t-117: platform admins only (no `tier`), as the page and its routes are.
        href: ADMIN_FEEDBACK_PATH,
        label: 'Feedback',
        icon: Inbox,
        description: 'What writers told the team: filter reports and move their status',
      },
      {
        // t-123: platform admins only (no `tier`), as the page and its routes are.
        href: ADMIN_INSIGHTS_PATH,
        label: 'Insights',
        icon: ChartColumnIncreasing,
        description: 'How writers use the product: activation, activity, lift, friction, retention',
      },
    ],
  });
}
