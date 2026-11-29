// @vitest-environment happy-dom

/**
 * Tests: the report's "Doesn't land with me" controls (t-115), on a view the
 * real engine's result builds, with the feedback route stubbed at `fetch`.
 *
 * @see components/app/feedback/doesnt-land.tsx
 * @see components/app/report/report.tsx
 * @see components/app/report/marked-up-copy.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { Report, type ReportVariant } from '@/components/app/report/report';
import { reportModelSchema, reportResultSchema, readableAssessment } from '@/lib/app/reports/input';
import { buildReportView, type ReportView } from '@/lib/app/reports/view';
import { apiAssessment, modelDocument } from '@/tests/unit/lib/app/reports/fixtures';
import { feedbackFetch, sent } from '@/tests/unit/components/app/feedback/helpers';

function fullView(): ReportView {
  const a = apiAssessment();
  const readable = readableAssessment(a);
  if (!readable) throw new Error('a report needs its text');
  return buildReportView({
    assessment: readable,
    result: reportResultSchema.parse(a.result),
    model: reportModelSchema.parse(modelDocument(true)),
  });
}

const controls = () => Array.from(document.querySelectorAll('[data-feedback-section]'));

/** Each control's section and item, as it will send them. */
const keys = () =>
  controls().map((c) => [
    c.getAttribute('data-feedback-section'),
    c.getAttribute('data-feedback-item'),
  ]);

let fetchMock: ReturnType<typeof feedbackFetch>;

beforeEach(() => {
  fetchMock = feedbackFetch({});
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('Report — "Doesn’t land with me" (t-115)', () => {
  it('sits on the verdict, each note, recommendation, appeal and dimension of the web report', () => {
    const view = fullView();
    // The fixture has something in every listed section, or the test proves less.
    expect(view.copy.notes.length).toBeGreaterThan(0);
    expect(view.recommendations.length).toBeGreaterThan(1);
    expect(view.dimensions.length).toBeGreaterThan(0);

    render(<Report view={view} variant="web" assessmentId="asm_1" />);

    const expected = [
      ['verdict', null],
      ...view.copy.notes.map((n) => ['copy', `note-${n.number}`]),
      ...view.recommendations.map((r) => ['recommendations', `rec-${r.number}`]),
      ...view.dimensions.flatMap((g) => [
        ['dimensions', g.id],
        ...g.rows.map((d) => ['dimensions', `dim-${d.id}`]),
      ]),
    ];
    expect(keys()).toEqual(expected);
    // Each sits inside the section it names.
    for (const c of controls()) {
      expect(c.closest('section')?.id).toBe(c.getAttribute('data-feedback-section'));
    }
  });

  it.each<ReportVariant>(['print', 'shared'])('renders none in the %s variant', (variant) => {
    render(<Report view={fullView()} variant={variant} assessmentId="asm_1" />);
    expect(controls()).toHaveLength(0);
    expect(screen.queryByText('Doesn’t land with me')).toBeNull();
  });

  it('renders none on a web report given no review to name', () => {
    render(<Report view={fullView()} variant="web" />);
    expect(controls()).toHaveLength(0);
  });

  it('sends the section id and the item’s own key, never its position', async () => {
    const view = fullView();
    // An empty section left out shifts every number after it: the keys must not.
    const withoutNotes: ReportView = { ...view, copy: { ...view.copy, notes: [] } };
    render(<Report view={withoutNotes} variant="web" assessmentId="asm_1" />);
    const second = view.recommendations[1];
    // Recommendations is § 03 here, where it is § 04 with the notes: the key is the same.
    expect(
      within(document.getElementById('recommendations') as HTMLElement).getByText('§ 03')
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: `Doesn’t land with me: recommendation ${second.number}` })
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('radio', { name: 'This review doesn’t land with me' })
    ).toBeChecked();
    fireEvent.change(within(dialog).getByLabelText('Your note'), {
      target: { value: 'This one misreads the audience.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(sent(fetchMock, 'POST', '/api/v1/feedback')).toHaveLength(1));
    expect(sent(fetchMock, 'POST', '/api/v1/feedback')[0]).toEqual({
      kind: 'review',
      message: 'This one misreads the audience.',
      assessmentId: 'asm_1',
      section: 'recommendations',
      item: `rec-${second.number}`,
      contextAccess: false,
    });
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'The HowDoesThisLand team will read it.'
    );
  });

  it('names the section alone for an id that does not fit an item key, rather than one the route refuses', async () => {
    const view = fullView();
    const [first, ...rest] = view.dimensions;
    const odd: ReportView = {
      ...view,
      dimensions: [
        {
          ...first,
          id: 'Eth.Group',
          rows: [{ ...first.rows[0], id: 'Eth.Competence' }, ...first.rows.slice(1)],
        },
        ...rest,
      ],
    };
    render(<Report view={odd} variant="web" assessmentId="asm_1" />);
    // The group's control names its section alone too.
    const group = screen.getByRole('button', { name: `Doesn’t land with me: ${first.name}` });
    expect(group).not.toHaveAttribute('data-feedback-item');
    fireEvent.click(
      screen.getByRole('button', { name: `Doesn’t land with me: ${first.rows[0].name}` })
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Your note'), { target: { value: 'Off.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent(fetchMock, 'POST', '/api/v1/feedback')).toHaveLength(1));
    expect(sent(fetchMock, 'POST', '/api/v1/feedback')[0]).toEqual({
      kind: 'review',
      message: 'Off.',
      assessmentId: 'asm_1',
      section: 'dimensions',
      contextAccess: false,
    });
  });

  it('sends the verdict with no item', async () => {
    render(<Report view={fullView()} variant="web" assessmentId="asm_1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Doesn’t land with me: the verdict' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('The HowDoesThisLand team reads every note.');
    fireEvent.change(within(dialog).getByLabelText('Your note'), {
      target: { value: 'Too harsh.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent(fetchMock, 'POST', '/api/v1/feedback')).toHaveLength(1));
    expect(sent(fetchMock, 'POST', '/api/v1/feedback')[0]).toEqual({
      kind: 'review',
      message: 'Too harsh.',
      assessmentId: 'asm_1',
      section: 'verdict',
      contextAccess: false,
    });
  });
});
