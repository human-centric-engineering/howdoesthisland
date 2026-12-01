// @vitest-environment happy-dom

/**
 * The root layout with app/brand-root.ts as Sunrise ships it (sunrise#1200).
 *
 * `app/brand-root.ts` is a fork-owned scaffold: no font classes and no extra
 * root metadata. This file reads it for real and pins that the root layout is
 * then exactly as it was before the seam existed: no class attribute on
 * `<html>`, and root metadata of the brand title and description only. A
 * filled scaffold is covered in brand-root-filled.test.tsx.
 *
 * FORK NOTE: a fork that fills the scaffold is expected to fail the matching
 * case here. Pin your values rather than deleting the case, so whatever you
 * have NOT filled keeps its guard.
 *
 * @see app/brand-root.ts · app/layout.tsx
 */

import { describe, it, expect, vi } from 'vitest';
import type { ReactElement } from 'react';

// The suite-wide analytics mock has no provider; the layout only names it here.
vi.mock('@/lib/analytics', () => ({ AnalyticsProvider: () => null }));

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-surface': 'consumer' })),
}));

import RootLayout, { metadata } from '@/app/layout';
import { brandFontClassName, brandRootMetadata } from '@/app/brand-root';
import { BRAND } from '@/lib/brand';
// FORK (HowDoesThisLand): our scaffold is filled (fonts and `metadataBase`), so
// each case is pinned to our values as the FORK NOTE above asks.
// Ledger: .context/app/platform-divergences.md row 11.
import { appFontVariables } from '@/components/app/brand/fonts';
import { env } from '@/lib/env';

describe('app/brand-root.ts, as shipped', () => {
  it('has no font classes and no extra root metadata', () => {
    // FORK: was '' and {}.
    expect(brandFontClassName).toBe(appFontVariables);
    expect(brandFontClassName).not.toBe('');
    expect(brandRootMetadata).toEqual({ metadataBase: new URL(env.NEXT_PUBLIC_APP_URL) });
  });

  it('leaves the root metadata as the brand title and description alone', () => {
    // FORK: our `metadataBase` merged over the brand title and description.
    expect(metadata).toEqual({
      title: { default: BRAND.name, template: `%s - ${BRAND.name}` },
      description: BRAND.description,
      metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
    });
  });

  it('renders <html> with no class attribute', async () => {
    const html = (await RootLayout({ children: null })) as ReactElement<{
      className?: string;
      'data-surface'?: string;
    }>;

    expect(html.type).toBe('html');
    // FORK: was undefined; our font classes.
    expect(html.props.className).toBe(appFontVariables);
    expect(html.props['data-surface']).toBe('consumer');
  });
});
