/**
 * App sitemap entries.
 *
 * **Fork-owned scaffold.** Sunrise ships this returning `[]` and does NOT
 * change it after release, so your edits here merge cleanly on upgrade (the
 * stable contract is this file's export, not its body).
 *
 * HowDoesThisLand's public pages, appended to the sitemap after Sunrise's
 * (`/`, `/about`, `/contact`, `/privacy`, `/terms`): the developer docs
 * (t-62), how a review works with its chapters and sources (t-63), the free
 * quick scan while its switch is on (t-68) and the worked example (t-69).
 * Until Sunrise 0.23.0 these were an edit to `app/sitemap.ts` (ledger row 25);
 * t-132 moved them here.
 *
 * It fails soft: if it throws or rejects, the error is logged and the sitemap
 * still serves Sunrise's pages without ours.
 *
 * Full guide: CUSTOMIZATION.md §4 · .context/seo/overview.md
 */
import { CHAPTERS } from '@/lib/app/explainer/chapters';
import { isQuickScanEnabled } from '@/lib/app/quick-scan/switch';
import type { AppSitemapEntry } from '@/lib/seo/sitemap-entry';

export function appSitemapEntries(): Promise<AppSitemapEntry[]> {
  const lastModified = new Date();
  const entries: AppSitemapEntry[] = [
    { path: '/developers', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/model', priority: 0.8, changeFrequency: 'monthly' },
    ...CHAPTERS.map((c): AppSitemapEntry => ({
      path: `/model/${c.slug}`,
      priority: 0.7,
      changeFrequency: 'monthly',
    })),
    { path: '/model/sources', priority: 0.5, changeFrequency: 'monthly' },
    // The sitemap is generated at build, so it follows the switch as deployed.
    ...(isQuickScanEnabled()
      ? [{ path: '/quick-scan', priority: 0.8, changeFrequency: 'monthly' } as const]
      : []),
    { path: '/example-review', priority: 0.8, changeFrequency: 'monthly' },
  ];
  return Promise.resolve(entries.map((entry) => ({ ...entry, lastModified })));
}
