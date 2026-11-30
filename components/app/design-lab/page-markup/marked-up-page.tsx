'use client';

import Image, { type StaticImageData } from 'next/image';
import { Kalam } from 'next/font/google';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LabBox, LabNote, LabPage } from '@/components/app/design-lab/page-markup/sample';
import '@/components/app/design-lab/page-markup/lab.css';

/**
 * The page-markup design lab (t-125): one captured page with its review drawn
 * on it in the sticky-note direction. Throwaway; t-127 builds the real view
 * to what this settles (`.context/app/page-markup.md`).
 */

const hand = Kalam({ subsets: ['latin'], weight: ['400', '700'], variable: '--pm-hand' });

/** The capture's width: every box is in these pixels. */
const CAPTURE_WIDTH = 1280;
/** Space kept between two stickies pushed down the margin. */
const STICKY_GAP = 12;
/** A gutter pin's size, in CSS pixels. */
const PIN_SIZE = 24;
/** The smallest scale a passage crop is drawn at on a narrow screen. */
const CROP_MIN_SCALE = 0.6;

export type MarkStyle = 'edge' | 'marker';
type Filter = 'all' | 'fix' | 'working';

interface Passage {
  id: string;
  notes: LabNote[];
  boxes: LabBox[];
  toFix: boolean;
}

/** Notes on the same words share one highlight and one sticky. */
function passagesOf(notes: LabNote[]): { placed: Passage[]; unplaced: Passage[] } {
  const byQuote = new Map<string, LabNote[]>();
  for (const n of notes) byQuote.set(n.quote, [...(byQuote.get(n.quote) ?? []), n]);
  const all = [...byQuote.values()].map((group) => {
    // What to fix leads; the rest keep their report order.
    const ordered = [...group].sort(
      (a, b) =>
        Number(b.polarity === 'weakness') - Number(a.polarity === 'weakness') || a.number - b.number
    );
    return {
      id: `p${Math.min(...group.map((n) => n.number))}`,
      notes: ordered,
      boxes: group[0].boxes,
      toFix: group.some((n) => n.polarity === 'weakness'),
    };
  });
  const placed = all
    .filter((p) => p.boxes.length > 0)
    .sort((a, b) => a.boxes[0].y - b.boxes[0].y || a.boxes[0].x - b.boxes[0].x);
  return { placed, unplaced: all.filter((p) => p.boxes.length === 0) };
}

function numbersLabel(notes: LabNote[]): string {
  const ns = notes.map((n) => n.number).sort((a, b) => a - b);
  if (ns.length === 1) return `Note ${ns[0]}`;
  const run = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  return run ? `Notes ${ns[0]}–${ns[ns.length - 1]}` : `Notes ${ns.join(', ')}`;
}

/** Narrow screens: the passage itself, cut from the capture at a readable scale. */
function PassageCrop({ passage, image }: { passage: Passage; image: StaticImageData }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = 16;
  const x0 = Math.max(0, Math.min(...passage.boxes.map((b) => b.x)) - pad);
  const x1 = Math.min(CAPTURE_WIDTH, Math.max(...passage.boxes.map((b) => b.x + b.w)) + pad);
  const y0 = Math.max(0, Math.min(...passage.boxes.map((b) => b.y)) - pad);
  const y1 = Math.max(...passage.boxes.map((b) => b.y + b.h)) + pad;
  // Fit the passage's width, but never below this, so the words stay readable.
  // and never above 1, where a screenshot only blurs.
  const scale = width ? Math.min(1, Math.max(width / (x1 - x0), CROP_MIN_SCALE)) : 0;
  return (
    <div
      ref={ref}
      className="pm-crop"
      aria-hidden
      style={{
        height: scale ? (y1 - y0) * scale : 0,
        backgroundImage: `url(${image.src})`,
        backgroundSize: `${CAPTURE_WIDTH * scale}px auto`,
        backgroundPosition: `${-x0 * scale}px ${-y0 * scale}px`,
      }}
    >
      {scale > 0 &&
        passage.boxes.map((b, i) => (
          <span
            key={i}
            className="pm-crop-hl"
            style={{
              left: (b.x - x0 - 2) * scale,
              top: (b.y - y0 - 1) * scale,
              width: (b.w + 4) * scale,
              height: (b.h + 2) * scale,
            }}
          />
        ))}
    </div>
  );
}

function Sticky({
  passage,
  active,
  onActive,
  unplaced = false,
  image,
}: {
  passage: Passage;
  image?: StaticImageData;
  active: boolean;
  onActive: (id: string | null) => void;
  unplaced?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [lead, ...rest] = passage.notes;
  const compact = !passage.toFix && !unplaced && !open;
  // A quick-scan strength is often just its dimension's name: say those in one line.
  const named = rest.filter((n) => n.polarity === 'strength' && n.note === n.dimensionName);
  const full = rest.filter((n) => !named.includes(n));
  const rec = passage.notes.find((n) => n.recommendation)?.recommendation ?? null;
  const rewrite = passage.notes.find((n) => n.rewrite)?.rewrite ?? null;
  return (
    <article
      id={`pm-sticky-${passage.id}`}
      className={`pm-sticky ${compact ? 'pm-compact' : ''} ${passage.toFix ? 'pm-fix' : 'pm-working'} ${unplaced ? 'pm-unplaced' : ''} ${active ? 'pm-active' : ''}`}
      onMouseEnter={() => onActive(passage.id)}
      onMouseLeave={() => onActive(null)}
      onFocus={() => onActive(passage.id)}
      onBlur={() => onActive(null)}
      aria-label={`${numbersLabel(passage.notes)}: ${lead.note}`}
    >
      <header className="pm-sticky-head">
        <span>{numbersLabel(passage.notes)}</span>
        <span>{unplaced ? 'Not on the page' : passage.toFix ? 'To fix' : 'Working'}</span>
      </header>
      {image && passage.boxes.length > 0 && <PassageCrop passage={passage} image={image} />}
      {compact ? (
        <button
          type="button"
          className="pm-tab"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          {[...new Set(passage.notes.map((n) => n.dimensionName))].join(' · ')}
          {passage.notes.some((n) => n.recommendation) ? ' · Try…' : ''}
        </button>
      ) : (
        <>
          <p className="pm-lead">{lead.note}</p>
          {lead.note !== lead.dimensionName && <p className="pm-dim">{lead.dimensionName}</p>}
          {full.map((n) => (
            <p key={n.number} className="pm-more">
              <span
                className={n.polarity === 'weakness' ? 'pm-dot-fix' : 'pm-dot-working'}
                aria-hidden
              />
              {n.note}
            </p>
          ))}
          {named.length > 0 && (
            <p className="pm-also">
              {passage.toFix || lead.polarity === 'weakness' ? 'Working here: ' : 'Also: '}
              {named.map((n) => n.dimensionName).join(' · ')}
            </p>
          )}
          {unplaced && (
            <p className="pm-why">
              {'“'}
              {lead.quote}
              {'” is on the page but was hidden when it was captured (here, a closed FAQ).'}
            </p>
          )}
          {rec && (
            <div className="pm-rec">
              <p>
                <b>Try:</b> {rec.text}
              </p>
              {rewrite ? (
                <p className="pm-rewrite">
                  <b>Rewrite:</b> {'“'}
                  {rewrite}
                  {'”'}
                </p>
              ) : (
                <button
                  type="button"
                  className="pm-write"
                  title="Opens the rewrite flow (not in the lab)"
                >
                  Write it
                </button>
              )}
            </div>
          )}
          {!passage.toFix && !unplaced && (
            <button type="button" className="pm-close" aria-expanded onClick={() => setOpen(false)}>
              Fold
            </button>
          )}
        </>
      )}
      {!unplaced && (
        <a className="pm-back" href={`#pm-pin-${passage.id}`}>
          Show on the page
        </a>
      )}
    </article>
  );
}

export function MarkedUpPage({
  page,
  image,
  mark,
}: {
  page: LabPage;
  image: StaticImageData;
  mark: MarkStyle;
}) {
  const { placed, unplaced } = useMemo(() => passagesOf(page.notes), [page.notes]);
  const [filter, setFilter] = useState<Filter>('all');
  const [active, setActive] = useState<string | null>(null);
  const shown = useMemo(
    () => placed.filter((p) => filter === 'all' || (filter === 'fix' ? p.toFix : !p.toFix)),
    [placed, filter]
  );

  // Desktop margin: each sticky starts level with its passage, pushed down past the one above.
  const figure = useRef<HTMLDivElement>(null);
  const margin = useRef<HTMLDivElement>(null);
  const [tops, setTops] = useState<Record<string, number>>({});
  const [pinTops, setPinTops] = useState<Record<string, number>>({});
  const [marginHeight, setMarginHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fig = figure.current;
    const mar = margin.current;
    if (!fig || !mar) return;
    const layout = () => {
      const scale = fig.clientWidth / CAPTURE_WIDTH;
      const pins: Record<string, number> = {};
      let pinFloor = 0;
      for (const p of shown) {
        const top = Math.max(p.boxes[0].y * scale - 2, pinFloor);
        pins[p.id] = top;
        pinFloor = top + PIN_SIZE + 4;
      }
      setPinTops(pins);
      if (getComputedStyle(mar).position !== 'relative') {
        setTops({});
        setMarginHeight(null);
        return;
      }
      const next: Record<string, number> = {};
      let floor = 0;
      for (const p of shown) {
        const el = mar.querySelector<HTMLElement>(`#pm-sticky-${p.id}`);
        const want = p.boxes[0].y * scale - 8;
        const top = Math.max(want, floor);
        next[p.id] = top;
        floor = top + (el?.offsetHeight ?? 0) + STICKY_GAP;
      }
      setTops(next);
      setMarginHeight(Math.max(fig.clientHeight, floor));
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(fig);
    for (const slot of mar.querySelectorAll('.pm-slot > *')) ro.observe(slot);
    return () => ro.disconnect();
  }, [shown]);

  const counts = {
    all: page.notes.length,
    fix: page.notes.filter((n) => n.polarity === 'weakness').length,
    working: page.notes.filter((n) => n.polarity === 'strength').length,
  };

  return (
    <div className={`pm ${hand.variable} pm-mark-${mark}`}>
      <div className="pm-filters" role="group" aria-label="Show">
        {(
          [
            ['all', `All ${counts.all}`],
            ['fix', `To fix ${counts.fix}`],
            ['working', `Working ${counts.working}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {unplaced.length > 0 && (
        <div className="pm-unplaced-row" aria-label="Notes not on the captured page">
          {unplaced.map((p) => (
            <Sticky key={p.id} passage={p} unplaced active={false} onActive={() => undefined} />
          ))}
        </div>
      )}
      <div className="pm-grid">
        <div className="pm-figure-row">
          <div className="pm-figure" ref={figure}>
            <Image
              src={image}
              alt={`Captured page: ${page.name}`}
              priority
              sizes="(min-width: 1100px) 880px, 100vw"
            />
            {shown.map((p, i) =>
              p.boxes.map((b, j) => (
                <span
                  key={`${p.id}-${j}`}
                  className={`pm-hl ${p.toFix ? 'pm-fix' : 'pm-working'} ${active === p.id ? 'pm-active' : ''}`}
                  style={{
                    left: `${((b.x - 3) / CAPTURE_WIDTH) * 100}%`,
                    top: `${((b.y - 2) / page.height) * 100}%`,
                    width: `${((b.w + 6) / CAPTURE_WIDTH) * 100}%`,
                    height: `${((b.h + 4) / page.height) * 100}%`,
                    ['--pm-tilt' as string]: `${(i % 3) - 1}deg`,
                  }}
                  onMouseEnter={() => setActive(p.id)}
                  onMouseLeave={() => setActive(null)}
                />
              ))
            )}
          </div>
          <div className="pm-gutter" aria-label="Notes on the page">
            {shown.map((p) => (
              <a
                key={p.id}
                id={`pm-pin-${p.id}`}
                href={`#pm-sticky-${p.id}`}
                className={`pm-pin ${p.toFix ? 'pm-fix' : 'pm-working'} ${active === p.id ? 'pm-active' : ''}`}
                style={pinTops[p.id] !== undefined ? { top: pinTops[p.id] } : undefined}
                aria-label={numbersLabel(p.notes)}
                onMouseEnter={() => setActive(p.id)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(p.id)}
                onBlur={() => setActive(null)}
              >
                {Math.min(...p.notes.map((n) => n.number))}
              </a>
            ))}
          </div>
        </div>
        <aside className="pm-margin-col" aria-label="Notes">
          <div
            className="pm-margin"
            ref={margin}
            style={marginHeight ? { height: marginHeight } : undefined}
          >
            {shown.map((p) => (
              <div
                key={p.id}
                className="pm-slot"
                style={tops[p.id] !== undefined ? { top: tops[p.id] } : undefined}
              >
                <Sticky passage={p} image={image} active={active === p.id} onActive={setActive} />
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
