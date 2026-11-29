// @vitest-environment happy-dom

/**
 * Tests: marking a feedback report as a calibration candidate (t-119) — what
 * the form offers while the review is shared and once it is not, what it
 * sends (the note, with If-Match), the answer it then shows, and a refusal
 * shown beside Save with the page read again.
 *
 * @see components/app/admin/feedback/candidate-form.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiClient: { put: vi.fn(), delete: vi.fn() },
}));

import { CandidateForm } from '@/components/app/admin/feedback/candidate-form';
import { apiClient, APIClientError } from '@/lib/api/client';
import type { AdminFeedbackReport } from '@/lib/app/feedback/wire';

const ENDPOINT = '/api/v1/admin/feedback/cmreport000000000000000001/calibration';
const NOTE = 'Ethos should be mid, not low.';

const REPORT: AdminFeedbackReport = {
  id: 'cmreport000000000000000001',
  kind: 'review',
  message: 'The verdict missed the point.',
  summary: null,
  target: {
    review: {
      state: 'present',
      frameworkVersion: { id: 'cmversion00000000000000001', label: 'Persuasion 0.6.0' },
    },
    section: 'verdict',
    item: null,
    rewrite: null,
    workspace: { id: 'cmorg000000000000000000001', name: 'Acme copy' },
  },
  contextAccess: true,
  conversationId: null,
  status: 'new',
  statusNote: null,
  statusChangedAt: null,
  canMarkCandidate: true,
  calibration: null,
  createdAt: '2026-11-28T10:00:00.000Z',
  version: '"v1"',
};

const MARKED: AdminFeedbackReport = {
  ...REPORT,
  calibration: { note: NOTE, markedAt: '2026-11-29T09:00:00.000Z', stillShared: true },
  version: '"v2"',
};

const noteBox = () =>
  screen.getByLabelText(/What the judges should have said/, { selector: 'textarea' });

beforeEach(() => vi.clearAllMocks());

describe('CandidateForm', () => {
  it('marks a shared report with the note, then shows it marked', async () => {
    vi.mocked(apiClient.put).mockResolvedValue(MARKED);
    const user = userEvent.setup();
    render(<CandidateForm report={REPORT} />);
    const mark = screen.getByRole('button', { name: 'Mark as a candidate' });
    // No note yet.
    expect(mark).toBeDisabled();

    await user.type(noteBox(), `  ${NOTE} `);
    await user.click(mark);

    expect(apiClient.put).toHaveBeenCalledWith(ENDPOINT, {
      body: { note: NOTE },
      options: { headers: { 'If-Match': '"v1"' } },
    });
    expect(await screen.findByRole('button', { name: 'Remove the mark' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
    expect(noteBox()).toHaveValue(NOTE);
  });

  it('takes the mark off', async () => {
    vi.mocked(apiClient.delete).mockResolvedValue({ ...REPORT, version: '"v3"' });
    const user = userEvent.setup();
    render(<CandidateForm report={MARKED} />);

    await user.click(screen.getByRole('button', { name: 'Remove the mark' }));

    expect(apiClient.delete).toHaveBeenCalledWith(ENDPOINT, {
      options: { headers: { 'If-Match': '"v2"' } },
    });
    expect(await screen.findByRole('button', { name: 'Mark as a candidate' })).toBeInTheDocument();
    expect(noteBox()).toHaveValue('');
  });

  it('offers only to take the mark off once the review is no longer shared', () => {
    render(
      <CandidateForm
        report={{
          ...MARKED,
          canMarkCandidate: false,
          calibration: { ...MARKED.calibration!, stillShared: false },
        }}
      />
    );

    expect(screen.getByText(/no longer shares this review/)).toBeInTheDocument();
    expect(noteBox()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Save note|Mark as/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove the mark' })).toBeEnabled();
  });

  it('shows nothing for a report that is not shared and not a candidate', () => {
    const { container } = render(<CandidateForm report={{ ...REPORT, canMarkCandidate: false }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a refusal beside Save, and reads the page again', async () => {
    vi.mocked(apiClient.put).mockRejectedValue(
      new APIClientError(
        'This report can be marked as a calibration candidate only while the writer lets the team see its review, and the review is still there.',
        'REVIEW_NOT_SHARED',
        409
      )
    );
    const user = userEvent.setup();
    const { rerender } = render(<CandidateForm report={REPORT} />);

    await user.type(noteBox(), NOTE);
    await user.click(screen.getByRole('button', { name: 'Mark as a candidate' }));

    expect(await screen.findByText(/only while the writer lets the team see/)).toBeInTheDocument();
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    // The refreshed report can no longer be marked: the refusal stays in view.
    rerender(<CandidateForm report={{ ...REPORT, canMarkCandidate: false, version: '"v9"' }} />);
    expect(screen.getByText(/only while the writer lets the team see/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as a candidate' })).not.toBeInTheDocument();
  });

  it('keeps the draft after a stale save when the stored note did not change', async () => {
    vi.mocked(apiClient.put).mockRejectedValue(
      new APIClientError('This changed since you opened it.', 'STALE_RECORD', 412)
    );
    const user = userEvent.setup();
    const { rerender } = render(<CandidateForm report={MARKED} />);
    await user.clear(noteBox());
    await user.type(noteBox(), 'Ethos should be high.');
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    await screen.findByText(/This changed since you opened it/);

    // Another admin changed only the status: the note is as it was.
    rerender(<CandidateForm report={{ ...MARKED, status: 'triaged', version: '"v5"' }} />);

    expect(noteBox()).toHaveValue('Ethos should be high.');
  });

  it('gives the draft way to a note another admin saved', () => {
    const { rerender } = render(<CandidateForm report={MARKED} />);

    rerender(
      <CandidateForm
        report={{
          ...MARKED,
          calibration: { ...MARKED.calibration!, note: 'Pathos is the problem.' },
          version: '"v6"',
        }}
      />
    );

    expect(noteBox()).toHaveValue('Pathos is the problem.');
  });
});
