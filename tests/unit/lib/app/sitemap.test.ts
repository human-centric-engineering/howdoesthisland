/**
 * Tests: HowDoesThisLand's public pages in the sitemap (t-62, t-63, t-68,
 * t-69; moved into the `lib/app/sitemap.ts` seam by t-132).
 *
 * Asserts the paths we add, the quick-scan switch, and that Sunrise's
 * `app/sitemap.ts` puts them on the app's address after its own pages.
 *
 * FORK NOTE: this is the seam's own test, so it reads `lib/app/sitemap.ts`
 * for real on purpose. A change to our public pages changes what it expects;
 * update the paths here and the pin in tests/unit/lib/app/defaults.test.ts.
 *
 * @see lib/app/sitemap.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted((): { NODE_ENV: string; QUICK_SCAN_ENABLED: boolean | undefined } => ({
  NODE_ENV: 'test',
  QUICK_SCAN_ENABLED: undefined,
}));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

import sitemap from '@/app/sitemap';
import { appSitemapEntries } from '@/lib/app/sitemap';
import { CHAPTERS } from '@/lib/app/explainer/chapters';

afterEach(() => {
  vi.unstubAllEnvs();
  mockEnv.QUICK_SCAN_ENABLED = undefined;
});

async function paths(): Promise<string[]> {
  return (await appSitemapEntries()).map((e) => e.path);
}

describe('appSitemapEntries', () => {
  it('lists the developer docs, how a review works with each chapter and its sources, and the worked example', async () => {
    const listed = await paths();
    expect(listed).toEqual(
      expect.arrayContaining([
        '/developers',
        '/model',
        '/model/sources',
        '/example-review',
        ...CHAPTERS.map((c) => `/model/${c.slug}`),
      ])
    );
    expect(CHAPTERS.length).toBeGreaterThan(0);
  });

  it('lists the free quick scan while its switch is on, and not when it is off', async () => {
    expect(await paths()).toContain('/quick-scan');
    mockEnv.QUICK_SCAN_ENABLED = false;
    expect(await paths()).not.toContain('/quick-scan');
  });

  it('dates every entry, as Sunrise dates its own pages', async () => {
    for (const entry of await appSitemapEntries()) {
      expect(entry.lastModified).toBeInstanceOf(Date);
    }
  });
});

describe('the sitemap Sunrise serves', () => {
  it('carries our pages on the app’s address, after Sunrise’s own', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://howdoesthisland.example');
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain('https://howdoesthisland.example/developers');
    expect(urls).toContain('https://howdoesthisland.example/example-review');
    const terms = urls.indexOf('https://howdoesthisland.example/terms');
    expect(terms).toBeGreaterThanOrEqual(0);
    expect(urls.indexOf('https://howdoesthisland.example/developers')).toBeGreaterThan(terms);
  });

  it('falls back to localhost when no address is set', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    expect((await sitemap()).map((e) => e.url)).toContain('http://localhost:3000/developers');
  });
});
