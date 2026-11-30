# The marked-up page

A review of a web page, drawn on a screenshot of that page: each note's words
highlighted where they sit, and the notes on sticky notes in the margin. It's
for the report and for marketing (f-page-markup, §28). Platform admins only for
now.

This file holds the design as each task settles it. t-125 settled **the look**,
below. t-126 adds the capture, and t-127 the view built to this.

## The look (t-125)

The owner chose highlighter and sticky notes from three rough directions
(decision on §28; the mockup is the Hub document
`marked-up-page-design-directions`). t-125 then tried that look on three
captured pages in a development-only lab: a dark site, a busy colourful site
and a long page. All three carried the copy and the 21 real quick-scan notes of
the dev database's "Ledgerline landing page" review. The lab was deleted before
merge; its screenshots are in t-125's PR. What follows is what t-127 builds.

### Notes on the same words share one passage

A real review stacks notes. The Ledgerline review's 21 notes fall on 12
passages: its call to action carries four, its founders' sentence three. So the
unit on the page is the **passage**: one quote, one highlight, one pin, one
sticky.

- **Colour:** a passage with any weakness is pink, "to fix". One with only
  strengths is green, "working". A mixed passage is pink, and names its
  strengths on the sticky ("Working here: …").
- **Numbers stay the report's.** The sticky's header lists its own notes'
  numbers: a range only when they run on without a gap ("Notes 17–20"),
  otherwise each one ("Notes 3, 7, 17"). A range over a gap would name notes
  that sit on other passages. The pin shows the lowest, so a note is the same
  note in the report and on the page.
- **Order inside a sticky:** what to fix first, then the rest in report order.

### Highlights

- A translucent fill (pink or green, 28%) with a 1px white keyline round the
  fill box, and a 3px edge in the full colour just **below** the box, outside
  the keyline (the edge itself has none: it was legible on every page tried).
- **Not a multiplied "marker" fill.** It disappears on a dark site, where
  multiplying by dark gives dark. Tried and rejected in the lab.
- **The edge sits below the box, not inside it.** Inside, on small body text
  scaled down beside the margin, it ran through the letters and read as a
  strike-through.
- **Why the keyline:** without it, pink on an orange section and green on a
  mint card nearly vanished on the busy page. With it they read everywhere, at
  the cost of looking a little boxy on text-heavy cards. A later refinement:
  the capture could sample each box's background and draw the keyline only on
  strong colours.
- Each passage is tilted by up to ±1°, so a run of highlights looks drawn
  rather than ruled.

### Pins

Pins sit in a **gutter between the screenshot and the margin**, level with the
start of their passage. They are pushed apart where passages share a line
(24px pins, 4px apart), and coloured like their passage. Pins on the
screenshot itself covered the site's own words: the headline's first letter,
and mid-line wherever a passage starts inside a paragraph. In the gutter they
also sit on the reader's path from highlight to sticky.

### The margin (wide screens, 1100px and up)

- The screenshot is up to 900px wide, with a 32px pin gutter and a 300px
  margin. Between 1100px and the width all three need at full size, the
  screenshot shrinks to fit; the gutter and margin keep their widths.
- Each sticky starts level with its passage and is pushed below the one above,
  12px apart.
- **"To fix" passages get a full sticky. "Working" passages get a one-line
  tab**: their dimensions' names, plus "Try…" where a recommendation is
  waiting. The tab unfolds on click and folds back. With every sticky full, the
  last sticky on the dense dark page sat about 500 screen pixels below its
  passage; with tabs, about 60 there and at most about 150 on the busy page. On
  the long page every sticky lands level with its passage.
- **Filter chips** above the page: All, To fix and Working, each with its
  count.

### A sticky

On paper that stays light in both themes (`#ffe3ec` to fix, `#dcf7ea` working,
ink `#2a2420`), with a strip of tape on full stickies. Top to bottom:

1. **Header**, in the mono face, 11px: the note numbers, and "To fix", "Working"
   or "Not on the page".
2. **The lead note** in the hand (Kalam 700, 19px). Then its dimension's name,
   in mono, when the note isn't just that name. Quick-scan strengths often are.
3. **Other full notes**, each with a pink or green dot.
4. **"Working here:"**: the strengths that are only a name, on one line.
5. **The recommendation**, in the reading face, 14px: "Try: …". Then the
   rewrite, where one has been made, or **Write it**, which opens the rewrite
   flow. Nothing is charged by showing the page (planning ruling, §28).

Kalam stayed legible at 16px and up, in both themes. The header and the
recommendation are deliberately not handwritten, because the handwriting is
the voice and the rest is the record.

### Notes not on the page

A note whose words were on the page but hidden when it was captured (here, a
closed FAQ) goes in a strip **above the screenshot**: a dashed, tape-less
sticky saying "Not on the page", with the quote and why. Not at the top of the
margin, where it pushed every other sticky out of line.

### Narrow screens (below 1100px)

The whole screenshot shrinks to the screen, so at phone width its words can't
be read. It stays as the overview, with its pins. Below it the stickies are
listed in passage order, and **each sticky carries a crop of its own passage**
from the screenshot, highlighted. The crop is scaled to fit the passage's width
but kept between 0.6× (readable) and 1× (beyond that the screenshot only
blurs). A long line is cut at the right edge, which is acceptable because the
sticky quotes it. Each sticky links back to its pin ("Show on the page").

### Linking and keyboard

- Hovering a highlight, a pin or a sticky outlines all three. So does focus on
  a pin or on anything inside a sticky (its link or buttons).
- Pins link to their sticky, and stickies back to their pin. A sticky reached
  through its pin's link is outlined as the link's target.
- A sticky isn't itself a tab stop. It isn't interactive, so focus goes to the
  pin and to the sticky's own controls (the lab's lint caught a focusable
  sticky: `jsx-a11y/no-noninteractive-tabindex`). Pins come before stickies in
  tab order.
- Movement (the tilt, the lift on focus) is off under `prefers-reduced-motion`.

## Found while settling the look, for later tasks

- **For t-126 (capture): text inside a closed `<details>` reports a position.**
  Its rects sit at the summary's line, so a first pass "placed" a note on words
  nobody can see. `checkVisibility()` doesn't catch it, because the text's
  parent is the `<details>` itself, which is visible; only its slot is hidden.
  The word map needs `checkVisibility()` **and** an explicit "inside a closed
  `<details>`, outside its summary" exclusion. With both, the FAQ note was
  unplaced on all three pages and every other note placed. That included a
  sentence set beside a large separate "4,000+" figure.
- **For t-126: overlays are captured too.** The app's own cookie banner landed
  in the lab's first screenshot. A site's cookie or chat overlay will do the
  same, and will cover words the word map thinks are visible. Decide whether to
  dismiss known overlays, or to test each word's centre with
  `elementFromPoint` before trusting it.
- **For t-127: weaknesses often have no recommendation.** In this review, none
  of the four weakness notes shares a dimension with a recommendation, so their
  stickies offer no "Write it", only the note ("A figure with no source. Say
  where it comes from."). The planning ruling says the margin shows the
  recommendation or an existing rewrite. Whether a weakness with no
  recommendation should also offer a rewrite is a question for the owner when
  t-127 starts.
