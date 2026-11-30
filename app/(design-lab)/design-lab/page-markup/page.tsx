import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { LAB_PAGES } from '@/components/app/design-lab/page-markup/sample';
import {
  MarkedUpPage,
  type MarkStyle,
} from '@/components/app/design-lab/page-markup/marked-up-page';
import darkShot from '@/components/app/design-lab/page-markup/dark.jpg';
import busyShot from '@/components/app/design-lab/page-markup/busy.jpg';
import longShot from '@/components/app/design-lab/page-markup/long.jpg';

/**
 * The page-markup design lab (t-125): the sticky-note direction drawn on three
 * captured pages, to settle its details before t-127 builds the real view.
 * Development only (404 elsewhere, as t-3's lab was); deleted before t-125 merges.
 */

export const metadata: Metadata = { title: 'Page markup lab', robots: { index: false } };

const SHOTS = { dark: darkShot, busy: busyShot, long: longShot } as const;

export default async function PageMarkupLab({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const sp = await searchParams;
  const page = LAB_PAGES.find((p) => p.slug === sp.page) ?? LAB_PAGES[0];
  const mark: MarkStyle = sp.mark === 'marker' ? 'marker' : 'edge';
  const href = (over: Record<string, string>) =>
    `?${new URLSearchParams({ page: page.slug, mark, ...over }).toString()}`;
  const shot = SHOTS[page.slug as keyof typeof SHOTS];

  return (
    <main style={{ background: 'var(--hd-desk)', minHeight: '100vh', padding: '0 0 64px' }}>
      <nav
        aria-label="Design lab"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px 18px',
          padding: '6px 16px',
          font: '12px/1.4 ui-monospace, Menlo, monospace',
          background: '#111',
          color: '#bbb',
        }}
      >
        <span>Lab · t-125</span>
        {LAB_PAGES.map((p) => (
          <Link
            key={p.slug}
            href={href({ page: p.slug })}
            style={{ color: p.slug === page.slug ? '#fff' : '#999' }}
          >
            {p.name}
          </Link>
        ))}
        <Link href={href({ mark: mark === 'edge' ? 'marker' : 'edge' })} style={{ color: '#999' }}>
          {`mark: ${mark}`}
        </Link>
        <span>theme follows the app&apos;s toggle</span>
      </nav>
      <div style={{ maxWidth: 1240, margin: '0 auto', padding: '32px max(4vw, 16px) 0' }}>
        <h1
          style={{
            font: '600 32px/1.1 var(--hd-font-display), serif',
            color: 'var(--hd-ink)',
            margin: '0 0 4px',
          }}
        >
          On the page
        </h1>
        <p
          style={{
            color: 'var(--hd-muted)',
            margin: '0 0 20px',
            font: '15px/1.5 var(--hd-font-read), serif',
          }}
        >
          {`${page.name}, made up, carrying the Ledgerline review's copy and its 21 real quick-scan notes.`}
        </p>
        <MarkedUpPage key={`${page.slug}-${mark}`} page={page} image={shot} mark={mark} />
      </div>
    </main>
  );
}
