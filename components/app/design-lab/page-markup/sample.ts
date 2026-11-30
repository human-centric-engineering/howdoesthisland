/**
 * Sample data for the page-markup design lab (t-125), generated once from the
 * Ledgerline landing page review in the dev database (a quick review, 21 notes)
 * and local-Chrome captures of three made-up pages carrying that copy. Note 21
 * is in a closed FAQ on every page, so it is not on the captured page. Note 19
 * carries a sample rewrite; no real rewrite exists. Deleted with the lab.
 */

export interface LabBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface LabNote {
  number: number;
  polarity: 'strength' | 'weakness';
  note: string;
  quote: string;
  dimensionName: string;
  recommendation: { number: number; impact: string; text: string } | null;
  rewrite: string | null;
  boxes: LabBox[];
}
export interface LabPage {
  slug: string;
  name: string;
  height: number;
  notes: LabNote[];
}

export const LAB_PAGES: LabPage[] = [
  {
    slug: 'dark',
    name: 'A dark site',
    height: 3156,
    notes: [
      {
        number: 1,
        polarity: 'strength',
        note: 'Stakes: pain and desire',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Stakes: pain and desire',
        recommendation: {
          number: 4,
          impact: 'high',
          text: 'Stakes: pain and desire scores 1 of 4. Describe the specific moment the reader realises the current way is not working, in their words.',
        },
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 182,
            w: 461,
            h: 76,
          },
          {
            x: 80,
            y: 249,
            w: 404,
            h: 76,
          },
          {
            x: 80,
            y: 315,
            w: 57,
            h: 76,
          },
          {
            x: 80,
            y: 382,
            w: 401,
            h: 76,
          },
        ],
      },
      {
        number: 2,
        polarity: 'strength',
        note: 'Cost of delay',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Cost of delay',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 182,
            w: 461,
            h: 76,
          },
          {
            x: 80,
            y: 249,
            w: 404,
            h: 76,
          },
          {
            x: 80,
            y: 315,
            w: 57,
            h: 76,
          },
          {
            x: 80,
            y: 382,
            w: 401,
            h: 76,
          },
        ],
      },
      {
        number: 3,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote: 'Ledgerline closes your books in minutes, not hours.',
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 481,
            w: 440,
            h: 26,
          },
          {
            x: 80,
            y: 516,
            w: 62,
            h: 26,
          },
        ],
      },
      {
        number: 4,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 835,
            w: 537,
            h: 28,
          },
          {
            x: 80,
            y: 868,
            w: 513,
            h: 28,
          },
          {
            x: 80,
            y: 902,
            w: 457,
            h: 28,
          },
        ],
      },
      {
        number: 5,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 835,
            w: 537,
            h: 28,
          },
          {
            x: 80,
            y: 868,
            w: 513,
            h: 28,
          },
          {
            x: 80,
            y: 902,
            w: 457,
            h: 28,
          },
        ],
      },
      {
        number: 6,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: "Here's why.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1367,
            w: 206,
            h: 48,
          },
        ],
      },
      {
        number: 7,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1444,
            w: 463,
            h: 20,
          },
          {
            x: 80,
            y: 1471,
            w: 447,
            h: 20,
          },
          {
            x: 80,
            y: 1498,
            w: 148,
            h: 20,
          },
        ],
      },
      {
        number: 8,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1444,
            w: 463,
            h: 20,
          },
          {
            x: 80,
            y: 1471,
            w: 447,
            h: 20,
          },
          {
            x: 80,
            y: 1498,
            w: 148,
            h: 20,
          },
        ],
      },
      {
        number: 9,
        polarity: 'strength',
        note: 'Borrowed credibility',
        quote: 'You review the exceptions, not the whole ledger.',
        dimensionName: 'Borrowed credibility',
        recommendation: {
          number: 3,
          impact: 'low',
          text: 'Borrowed credibility scores 2 of 4. Replace vague praise with a named source, their role and the outcome they got.',
        },
        rewrite: null,
        boxes: [
          {
            x: 232,
            y: 1498,
            w: 311,
            h: 20,
          },
          {
            x: 80,
            y: 1525,
            w: 51,
            h: 20,
          },
        ],
      },
      {
        number: 10,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1802,
            w: 781,
            h: 48,
          },
        ],
      },
      {
        number: 11,
        polarity: 'strength',
        note: 'Empathy and emotional resonance',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Empathy and emotional resonance',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1802,
            w: 781,
            h: 48,
          },
        ],
      },
      {
        number: 12,
        polarity: 'strength',
        note: 'Mechanism and reasoning',
        quote:
          "That's why every match is explained, every change is logged, and your data never leaves the UK.",
        dimensionName: 'Mechanism and reasoning',
        recommendation: {
          number: 9,
          impact: 'low',
          text: "Mechanism and reasoning scores 2 of 4. After each claim, add 'because...' or 'which means...'.",
        },
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 1879,
            w: 736,
            h: 20,
          },
        ],
      },
      {
        number: 13,
        polarity: 'strength',
        note: 'Competence and judgement',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Competence and judgement',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 2077,
            w: 920,
            h: 20,
          },
        ],
      },
      {
        number: 14,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 2077,
            w: 920,
            h: 20,
          },
        ],
      },
      {
        number: 15,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 80,
            y: 2077,
            w: 920,
            h: 20,
          },
        ],
      },
      {
        number: 16,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: 'Your first quarter-end of the year is six weeks away.',
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 406,
            y: 2306,
            w: 469,
            h: 53,
          },
          {
            x: 436,
            y: 2377,
            w: 408,
            h: 53,
          },
          {
            x: 584,
            y: 2447,
            w: 112,
            h: 53,
          },
        ],
      },
      {
        number: 17,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 390,
            y: 2531,
            w: 500,
            h: 22,
          },
          {
            x: 369,
            y: 2562,
            w: 542,
            h: 22,
          },
          {
            x: 627,
            y: 2592,
            w: 27,
            h: 22,
          },
        ],
      },
      {
        number: 18,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 390,
            y: 2531,
            w: 500,
            h: 22,
          },
          {
            x: 369,
            y: 2562,
            w: 542,
            h: 22,
          },
          {
            x: 627,
            y: 2592,
            w: 27,
            h: 22,
          },
        ],
      },
      {
        number: 19,
        polarity: 'strength',
        note: 'Fit to the moment',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Fit to the moment',
        recommendation: {
          number: 12,
          impact: 'low',
          text: 'Fit to the moment scores 2 of 4. Connect the message to a current shift, event or season the reader recognises.',
        },
        rewrite:
          'Quarter-end is six weeks away and most practices are already behind on bank feeds. Start a free 30-day trial today and import last month in under ten minutes.',
        boxes: [
          {
            x: 390,
            y: 2531,
            w: 500,
            h: 22,
          },
          {
            x: 369,
            y: 2562,
            w: 542,
            h: 22,
          },
          {
            x: 627,
            y: 2592,
            w: 27,
            h: 22,
          },
        ],
      },
      {
        number: 20,
        polarity: 'strength',
        note: 'Genuine, shared urgency',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Genuine, shared urgency',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 390,
            y: 2531,
            w: 500,
            h: 22,
          },
          {
            x: 369,
            y: 2562,
            w: 542,
            h: 22,
          },
          {
            x: 627,
            y: 2592,
            w: 27,
            h: 22,
          },
        ],
      },
      {
        number: 21,
        polarity: 'strength',
        note: 'Structure and flow',
        quote:
          "If it doesn't save you at least four hours in your first month, we'll tell you so ourselves.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [],
      },
    ],
  },
  {
    slug: 'busy',
    name: 'A busy, colourful site',
    height: 2635,
    notes: [
      {
        number: 1,
        polarity: 'strength',
        note: 'Stakes: pain and desire',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Stakes: pain and desire',
        recommendation: {
          number: 4,
          impact: 'high',
          text: 'Stakes: pain and desire scores 1 of 4. Describe the specific moment the reader realises the current way is not working, in their words.',
        },
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 172,
            w: 416,
            h: 79,
          },
          {
            x: 60,
            y: 231,
            w: 428,
            h: 79,
          },
          {
            x: 60,
            y: 290,
            w: 353,
            h: 79,
          },
        ],
      },
      {
        number: 2,
        polarity: 'strength',
        note: 'Cost of delay',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Cost of delay',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 172,
            w: 416,
            h: 79,
          },
          {
            x: 60,
            y: 231,
            w: 428,
            h: 79,
          },
          {
            x: 60,
            y: 290,
            w: 353,
            h: 79,
          },
        ],
      },
      {
        number: 3,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote: 'Ledgerline closes your books in minutes, not hours.',
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 68,
            y: 381,
            w: 535,
            h: 30,
          },
        ],
      },
      {
        number: 4,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 433,
            y: 688,
            w: 743,
            h: 30,
          },
          {
            x: 433,
            y: 722,
            w: 735,
            h: 30,
          },
        ],
      },
      {
        number: 5,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 433,
            y: 688,
            w: 743,
            h: 30,
          },
          {
            x: 433,
            y: 722,
            w: 735,
            h: 30,
          },
        ],
      },
      {
        number: 6,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: "Here's why.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 88,
            y: 930,
            w: 137,
            h: 36,
          },
        ],
      },
      {
        number: 7,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 88,
            y: 981,
            w: 268,
            h: 25,
          },
          {
            x: 88,
            y: 1009,
            w: 316,
            h: 25,
          },
          {
            x: 88,
            y: 1037,
            w: 276,
            h: 25,
          },
          {
            x: 88,
            y: 1065,
            w: 246,
            h: 25,
          },
        ],
      },
      {
        number: 8,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 88,
            y: 981,
            w: 268,
            h: 25,
          },
          {
            x: 88,
            y: 1009,
            w: 316,
            h: 25,
          },
          {
            x: 88,
            y: 1037,
            w: 276,
            h: 25,
          },
          {
            x: 88,
            y: 1065,
            w: 246,
            h: 25,
          },
        ],
      },
      {
        number: 9,
        polarity: 'strength',
        note: 'Borrowed credibility',
        quote: 'You review the exceptions, not the whole ledger.',
        dimensionName: 'Borrowed credibility',
        recommendation: {
          number: 3,
          impact: 'low',
          text: 'Borrowed credibility scores 2 of 4. Replace vague praise with a named source, their role and the outcome they got.',
        },
        rewrite: null,
        boxes: [
          {
            x: 484,
            y: 984,
            w: 277,
            h: 25,
          },
          {
            x: 484,
            y: 1012,
            w: 109,
            h: 25,
          },
        ],
      },
      {
        number: 10,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 1429,
            w: 439,
            h: 60,
          },
          {
            x: 60,
            y: 1475,
            w: 406,
            h: 60,
          },
        ],
      },
      {
        number: 11,
        polarity: 'strength',
        note: 'Empathy and emotional resonance',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Empathy and emotional resonance',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 1429,
            w: 439,
            h: 60,
          },
          {
            x: 60,
            y: 1475,
            w: 406,
            h: 60,
          },
        ],
      },
      {
        number: 12,
        polarity: 'strength',
        note: 'Mechanism and reasoning',
        quote:
          "That's why every match is explained, every change is logged, and your data never leaves the UK.",
        dimensionName: 'Mechanism and reasoning',
        recommendation: {
          number: 9,
          impact: 'low',
          text: "Mechanism and reasoning scores 2 of 4. After each claim, add 'because...' or 'which means...'.",
        },
        rewrite: null,
        boxes: [
          {
            x: 875,
            y: 981,
            w: 293,
            h: 25,
          },
          {
            x: 875,
            y: 1009,
            w: 309,
            h: 25,
          },
          {
            x: 875,
            y: 1037,
            w: 164,
            h: 25,
          },
        ],
      },
      {
        number: 13,
        polarity: 'strength',
        note: 'Competence and judgement',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Competence and judgement',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 665,
            y: 1438,
            w: 522,
            h: 27,
          },
          {
            x: 665,
            y: 1469,
            w: 510,
            h: 27,
          },
          {
            x: 665,
            y: 1500,
            w: 39,
            h: 27,
          },
        ],
      },
      {
        number: 14,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 665,
            y: 1438,
            w: 522,
            h: 27,
          },
          {
            x: 665,
            y: 1469,
            w: 510,
            h: 27,
          },
          {
            x: 665,
            y: 1500,
            w: 39,
            h: 27,
          },
        ],
      },
      {
        number: 15,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 665,
            y: 1438,
            w: 522,
            h: 27,
          },
          {
            x: 665,
            y: 1469,
            w: 510,
            h: 27,
          },
          {
            x: 665,
            y: 1500,
            w: 39,
            h: 27,
          },
        ],
      },
      {
        number: 16,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: 'Your first quarter-end of the year is six weeks away.',
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 1750,
            w: 496,
            h: 71,
          },
          {
            x: 60,
            y: 1831,
            w: 539,
            h: 71,
          },
          {
            x: 60,
            y: 1911,
            w: 131,
            h: 71,
          },
        ],
      },
      {
        number: 17,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 2010,
            w: 463,
            h: 29,
          },
          {
            x: 60,
            y: 2042,
            w: 476,
            h: 29,
          },
          {
            x: 60,
            y: 2075,
            w: 238,
            h: 29,
          },
        ],
      },
      {
        number: 18,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 2010,
            w: 463,
            h: 29,
          },
          {
            x: 60,
            y: 2042,
            w: 476,
            h: 29,
          },
          {
            x: 60,
            y: 2075,
            w: 238,
            h: 29,
          },
        ],
      },
      {
        number: 19,
        polarity: 'strength',
        note: 'Fit to the moment',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Fit to the moment',
        recommendation: {
          number: 12,
          impact: 'low',
          text: 'Fit to the moment scores 2 of 4. Connect the message to a current shift, event or season the reader recognises.',
        },
        rewrite:
          'Quarter-end is six weeks away and most practices are already behind on bank feeds. Start a free 30-day trial today and import last month in under ten minutes.',
        boxes: [
          {
            x: 60,
            y: 2010,
            w: 463,
            h: 29,
          },
          {
            x: 60,
            y: 2042,
            w: 476,
            h: 29,
          },
          {
            x: 60,
            y: 2075,
            w: 238,
            h: 29,
          },
        ],
      },
      {
        number: 20,
        polarity: 'strength',
        note: 'Genuine, shared urgency',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Genuine, shared urgency',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 60,
            y: 2010,
            w: 463,
            h: 29,
          },
          {
            x: 60,
            y: 2042,
            w: 476,
            h: 29,
          },
          {
            x: 60,
            y: 2075,
            w: 238,
            h: 29,
          },
        ],
      },
      {
        number: 21,
        polarity: 'strength',
        note: 'Structure and flow',
        quote:
          "If it doesn't save you at least four hours in your first month, we'll tell you so ourselves.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [],
      },
    ],
  },
  {
    slug: 'long',
    name: 'A long page',
    height: 4569,
    notes: [
      {
        number: 1,
        polarity: 'strength',
        note: 'Stakes: pain and desire',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Stakes: pain and desire',
        recommendation: {
          number: 4,
          impact: 'high',
          text: 'Stakes: pain and desire scores 1 of 4. Describe the specific moment the reader realises the current way is not working, in their words.',
        },
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 147,
            w: 599,
            h: 57,
          },
          {
            x: 280,
            y: 202,
            w: 570,
            h: 57,
          },
        ],
      },
      {
        number: 2,
        polarity: 'strength',
        note: 'Cost of delay',
        quote: 'Stop losing your Sunday nights to spreadsheets.',
        dimensionName: 'Cost of delay',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 147,
            w: 599,
            h: 57,
          },
          {
            x: 280,
            y: 202,
            w: 570,
            h: 57,
          },
        ],
      },
      {
        number: 3,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote: 'Ledgerline closes your books in minutes, not hours.',
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 288,
            w: 522,
            h: 26,
          },
        ],
      },
      {
        number: 4,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 306,
            y: 1156,
            w: 659,
            h: 32,
          },
          {
            x: 306,
            y: 1194,
            w: 662,
            h: 32,
          },
          {
            x: 306,
            y: 1232,
            w: 430,
            h: 32,
          },
        ],
      },
      {
        number: 5,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Over 4,000 independent accountants already trust us with their clients' numbers, and 92% of them say they finish month-end a full day earlier.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 306,
            y: 1156,
            w: 659,
            h: 32,
          },
          {
            x: 306,
            y: 1194,
            w: 662,
            h: 32,
          },
          {
            x: 306,
            y: 1232,
            w: 430,
            h: 32,
          },
        ],
      },
      {
        number: 6,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: "Here's why.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 1812,
            w: 160,
            h: 35,
          },
        ],
      },
      {
        number: 7,
        polarity: 'strength',
        note: 'Specific claims and evidence',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Specific claims and evidence',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 1872,
            w: 708,
            h: 21,
          },
          {
            x: 280,
            y: 1905,
            w: 453,
            h: 21,
          },
        ],
      },
      {
        number: 8,
        polarity: 'weakness',
        note: 'A figure with no source. Say where it comes from.',
        quote:
          "Ledgerline reads every bank feed overnight, matches 98% of transactions on its own, and flags the handful it can't place with a clear reason.",
        dimensionName: 'Claims you can stand behind',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 1872,
            w: 708,
            h: 21,
          },
          {
            x: 280,
            y: 1905,
            w: 453,
            h: 21,
          },
        ],
      },
      {
        number: 9,
        polarity: 'strength',
        note: 'Borrowed credibility',
        quote: 'You review the exceptions, not the whole ledger.',
        dimensionName: 'Borrowed credibility',
        recommendation: {
          number: 3,
          impact: 'low',
          text: 'Borrowed credibility scores 2 of 4. Replace vague praise with a named source, their role and the outcome they got.',
        },
        rewrite: null,
        boxes: [
          {
            x: 738,
            y: 1905,
            w: 255,
            h: 21,
          },
          {
            x: 280,
            y: 1937,
            w: 143,
            h: 21,
          },
        ],
      },
      {
        number: 10,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 2436,
            w: 369,
            h: 21,
          },
        ],
      },
      {
        number: 11,
        polarity: 'strength',
        note: 'Empathy and emotional resonance',
        quote: 'We know how much is riding on your name.',
        dimensionName: 'Empathy and emotional resonance',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 2436,
            w: 369,
            h: 21,
          },
        ],
      },
      {
        number: 12,
        polarity: 'strength',
        note: 'Mechanism and reasoning',
        quote:
          "That's why every match is explained, every change is logged, and your data never leaves the UK.",
        dimensionName: 'Mechanism and reasoning',
        recommendation: {
          number: 9,
          impact: 'low',
          text: "Mechanism and reasoning scores 2 of 4. After each claim, add 'because...' or 'which means...'.",
        },
        rewrite: null,
        boxes: [
          {
            x: 653,
            y: 2436,
            w: 307,
            h: 21,
          },
          {
            x: 280,
            y: 2469,
            w: 488,
            h: 21,
          },
        ],
      },
      {
        number: 13,
        polarity: 'strength',
        note: 'Competence and judgement',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Competence and judgement',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3069,
            w: 712,
            h: 21,
          },
          {
            x: 280,
            y: 3102,
            w: 283,
            h: 21,
          },
        ],
      },
      {
        number: 14,
        polarity: 'weakness',
        note: 'Starts with the author, not the reader.',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Goodwill and reader focus',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3069,
            w: 712,
            h: 21,
          },
          {
            x: 280,
            y: 3102,
            w: 283,
            h: 21,
          },
        ],
      },
      {
        number: 15,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "We were founded by two accountants who spent ten years doing this by hand, and we built the tool we wished we'd had.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3069,
            w: 712,
            h: 21,
          },
          {
            x: 280,
            y: 3102,
            w: 283,
            h: 21,
          },
        ],
      },
      {
        number: 16,
        polarity: 'strength',
        note: 'Structure and flow',
        quote: 'Your first quarter-end of the year is six weeks away.',
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3818,
            w: 432,
            h: 21,
          },
        ],
      },
      {
        number: 17,
        polarity: 'strength',
        note: 'Concreteness and vividness',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Concreteness and vividness',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3870,
            w: 697,
            h: 21,
          },
          {
            x: 280,
            y: 3902,
            w: 362,
            h: 21,
          },
        ],
      },
      {
        number: 18,
        polarity: 'strength',
        note: 'Story and narrative',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Story and narrative',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3870,
            w: 697,
            h: 21,
          },
          {
            x: 280,
            y: 3902,
            w: 362,
            h: 21,
          },
        ],
      },
      {
        number: 19,
        polarity: 'strength',
        note: 'Fit to the moment',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Fit to the moment',
        recommendation: {
          number: 12,
          impact: 'low',
          text: 'Fit to the moment scores 2 of 4. Connect the message to a current shift, event or season the reader recognises.',
        },
        rewrite:
          'Quarter-end is six weeks away and most practices are already behind on bank feeds. Start a free 30-day trial today and import last month in under ten minutes.',
        boxes: [
          {
            x: 280,
            y: 3870,
            w: 697,
            h: 21,
          },
          {
            x: 280,
            y: 3902,
            w: 362,
            h: 21,
          },
        ],
      },
      {
        number: 20,
        polarity: 'strength',
        note: 'Genuine, shared urgency',
        quote:
          "Start a free 30-day trial today, import last month's books in under ten minutes, and see the difference before the pressure is on.",
        dimensionName: 'Genuine, shared urgency',
        recommendation: null,
        rewrite: null,
        boxes: [
          {
            x: 280,
            y: 3870,
            w: 697,
            h: 21,
          },
          {
            x: 280,
            y: 3902,
            w: 362,
            h: 21,
          },
        ],
      },
      {
        number: 21,
        polarity: 'strength',
        note: 'Structure and flow',
        quote:
          "If it doesn't save you at least four hours in your first month, we'll tell you so ourselves.",
        dimensionName: 'Structure and flow',
        recommendation: null,
        rewrite: null,
        boxes: [],
      },
    ],
  },
];
