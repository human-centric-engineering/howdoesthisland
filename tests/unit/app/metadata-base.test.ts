/**
 * Tests: the root layout's `metadataBase` (t-62).
 *
 * The share cards' `og:image` and `twitter:image` URLs are absolute. Without
 * a `metadataBase`, Next builds them on `http://localhost:<port>` everywhere
 * but Vercel, so on our own servers every card would point at localhost. The
 * base is the app's own URL. From Sunrise 0.23.0 the root layout sets it from
 * `NEXT_PUBLIC_APP_URL` itself (sunrise#1205), so t-132 dropped the one we
 * set in `app/brand-root.ts`; this holds the layout to it for our cards.
 *
 * @see app/layout.tsx · lib/seo/metadata-base.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('the root layout', () => {
  it('bases the social cards’ URLs on the app’s own URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://howdoesthisland.example');
    vi.resetModules();
    const { metadata } = await import('@/app/layout');
    expect(metadata.metadataBase).toEqual(new URL('https://howdoesthisland.example'));
  });
});
