// @vitest-environment happy-dom

/**
 * Tests: the feedback inbox panel (t-117) — the filters written to the URL,
 * each report with what it is about (a review since deleted as no longer
 * available), its conversation and review access, and moving its status with
 * a note: what is sent, the row showing the answer, and a failure shown
 * beside Save.
 *
 * @see components/app/admin/feedback/feedback-panel.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/admin/feedback',
}));
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiClient: { patch: vi.fn() },
}));

import { FeedbackPanel } from '@/components/app/admin/feedback/feedback-panel';
import { apiClient, APIClientError } from '@/lib/api/client';
import {
  adminFeedbackContextPath,
  type AdminFeedbackList,
  type AdminFeedbackReport,
} from '@/lib/app/feedback/wire';

const VERSION = { id: 'cmversion00000000000000001', label: 'Persuasion 0.6.0' };

const DISPUTE: AdminFeedbackReport = {
  id: 'cmreport000000000000000001',
  kind: 'review',
  message: 'The verdict missed that my reader is a regulator.',
  summary: 'They want it judged for a regulator.',
  target: {
    review: { state: 'present', frameworkVersion: VERSION },
    section: 'recommendations',
    item: 'rec-3',
    rewrite: null,
    workspace: { id: 'cmorg000000000000000000001', name: 'Acme copy' },
  },
  contextAccess: true,
  conversationId: 'cmconv0000000000000000001',
  status: 'new',
  statusNote: null,
  statusChangedAt: null,
  canMarkCandidate: true,
  calibration: null,
  createdAt: '2026-11-28T10:00:00.000Z',
  version: '"v-dispute"',
};

const GONE: AdminFeedbackReport = {
  ...DISPUTE,
  id: 'cmreport000000000000000002',
  kind: 'rewrite',
  message: 'The rewrite lost my voice.',
  summary: null,
  target: {
    review: { state: 'unavailable' },
    section: null,
    item: null,
    rewrite: 'unavailable',
    workspace: null,
  },
  contextAccess: false,
  conversationId: null,
  status: 'triaged',
  statusNote: 'Asked the editor',
  statusChangedAt: '2026-11-28T12:00:00.000Z',
  version: '"v-gone"',
};

const LIST: AdminFeedbackList = {
  reports: [DISPUTE, GONE],
  truncated: false,
  frameworkVersions: [VERSION],
};

function setup(list: AdminFeedbackList = LIST, filters = {}) {
  const user = userEvent.setup();
  render(<FeedbackPanel initial={list} filters={filters} />);
  return { user };
}

/** A report's row, found by its words. */
const rowOf = (words: string) => {
  const row = screen.getByText(words).closest('tr');
  if (!row) throw new Error(`no row for ${words}`);
  return within(row);
};

beforeEach(() => vi.clearAllMocks());

describe('the list', () => {
  it('shows each report’s words, summary, target, the writer’s agreement, and that it came from a conversation', () => {
    setup();
    const dispute = rowOf(DISPUTE.message);
    expect(dispute.getByText(/They want it judged for a regulator\./)).toBeInTheDocument();
    expect(dispute.getByText('Review · Persuasion 0.6.0')).toBeInTheDocument();
    expect(dispute.getByText('recommendations · rec-3')).toBeInTheDocument();
    expect(dispute.getByText('Acme copy')).toBeInTheDocument();
    expect(dispute.getByText('Granted')).toBeInTheDocument();
    expect(dispute.getByText('Sent after a conversation')).toBeInTheDocument();
    // The conversation is the writer's: the only link is to what the report is about,
    // which the writer has agreed to share.
    expect(dispute.getAllByRole('link')).toHaveLength(1);
    expect(dispute.getByRole('link', { name: 'See what it’s about' })).toHaveAttribute(
      'href',
      adminFeedbackContextPath(DISPUTE.id)
    );
    expect(adminFeedbackContextPath(DISPUTE.id)).toBe('/admin/feedback/cmreport000000000000000001');
  });

  it('heads the column as the writer’s agreement', () => {
    setup();
    expect(screen.getByRole('columnheader', { name: 'Writer’s agreement' })).toBeInTheDocument();
  });

  it('says a review, rewrite or workspace since deleted is gone, and says nothing of a conversation it lacks', () => {
    setup();
    const gone = rowOf(GONE.message);
    expect(gone.getByText('Review no longer available')).toBeInTheDocument();
    expect(gone.getByText('Rewrite no longer available')).toBeInTheDocument();
    expect(gone.getByText('Workspace since deleted')).toBeInTheDocument();
    expect(gone.getByText('Not granted')).toBeInTheDocument();
    // Nothing is shared, so there is nothing to open.
    expect(gone.queryByRole('link', { name: 'See what it’s about' })).not.toBeInTheDocument();
    expect(gone.queryByText('Sent after a conversation')).not.toBeInTheDocument();
  });

  it('says when the list is empty, and whether filters emptied it', () => {
    const empty = { ...LIST, reports: [] };
    const { unmount } = render(<FeedbackPanel initial={empty} filters={{}} />);
    expect(screen.getByText('No feedback yet.')).toBeInTheDocument();
    unmount();
    render(<FeedbackPanel initial={empty} filters={{ status: 'new' }} />);
    expect(screen.getByText('No report matches these filters.')).toBeInTheDocument();
  });

  it('takes the rows of a new read with the same filters', () => {
    const { rerender } = render(<FeedbackPanel initial={LIST} filters={{}} />);
    const fresh = { ...LIST, reports: [{ ...GONE, message: 'A report sent since.' }] };

    rerender(<FeedbackPanel initial={fresh} filters={{}} />);

    expect(screen.getByText('A report sent since.')).toBeInTheDocument();
    expect(screen.queryByText(DISPUTE.message)).not.toBeInTheDocument();
  });

  it('shows a framework version the URL names that is not listed, rather than “Any version”', () => {
    setup(LIST, { frameworkVersionId: 'cmgone0000000000000000001' });
    const select = within(screen.getByRole('search', { name: 'Filter feedback' })).getByLabelText(
      /Framework version/,
      { selector: 'select' }
    );
    expect(select).toHaveValue('cmgone0000000000000000001');
    expect(within(select).getByRole('option', { selected: true })).toHaveTextContent(
      'Unknown version'
    );
  });

  it('says when more reports match than are listed', () => {
    setup({ ...LIST, truncated: true });
    expect(screen.getByText(/Showing the newest 200/)).toBeInTheDocument();
  });
});

describe('the filters', () => {
  it('writes what is chosen to the URL, and nothing that is not', async () => {
    const { user } = setup();
    const form = within(screen.getByRole('search', { name: 'Filter feedback' }));
    await user.selectOptions(form.getByLabelText('Kind'), 'rewrite');
    await user.selectOptions(
      form.getByLabelText(/Framework version/, { selector: 'select' }),
      VERSION.id
    );
    await user.selectOptions(form.getByLabelText(/Section/, { selector: 'select' }), 'verdict');
    await user.type(form.getByLabelText('Words'), '  lost my voice ');
    await user.click(form.getByRole('button', { name: 'Filter' }));

    expect(nav.push).toHaveBeenCalledWith(
      `/admin/feedback?kind=rewrite&frameworkVersionId=${VERSION.id}&section=verdict&q=lost+my+voice`
    );
  });

  it('starts from the filters the page was read with, and clears them all', async () => {
    const { user } = setup(LIST, { status: 'triaged', from: '2026-11-01' });
    const form = within(screen.getByRole('search', { name: 'Filter feedback' }));
    expect(form.getByLabelText('Status')).toHaveValue('triaged');
    expect(form.getByLabelText(/Sent from/, { selector: 'input' })).toHaveValue('2026-11-01');

    await user.selectOptions(form.getByLabelText('Status'), '');
    await user.click(form.getByRole('button', { name: 'Filter' }));
    expect(nav.push).toHaveBeenLastCalledWith('/admin/feedback?from=2026-11-01');

    await user.click(form.getByRole('button', { name: 'Clear' }));
    expect(nav.push).toHaveBeenLastCalledWith('/admin/feedback');
  });

  it('clears edits not yet sent, even with no filters in the URL', async () => {
    const { user } = setup();
    const form = within(screen.getByRole('search', { name: 'Filter feedback' }));
    await user.selectOptions(form.getByLabelText('Kind'), 'rewrite');
    await user.type(form.getByLabelText('Words'), 'voice');

    await user.click(form.getByRole('button', { name: 'Clear' }));

    expect(form.getByLabelText('Kind')).toHaveValue('');
    expect(form.getByLabelText('Words')).toHaveValue('');
  });
});

describe('changing a status', () => {
  it('sends the status and the note, then shows what the route answered', async () => {
    vi.mocked(apiClient.patch).mockResolvedValue({
      ...DISPUTE,
      status: 'actioned',
      statusNote: 'Judges retuned',
      statusChangedAt: '2026-11-29T09:00:00.000Z',
    });
    const { user } = setup();
    const row = rowOf(DISPUTE.message);
    const save = row.getByRole('button', { name: 'Save' });
    // Nothing changed yet.
    expect(save).toBeDisabled();

    await user.selectOptions(row.getByLabelText('Status'), 'actioned');
    await user.type(row.getByLabelText(/Note/, { selector: 'textarea' }), '  Judges retuned ');
    await user.click(save);

    expect(apiClient.patch).toHaveBeenCalledWith(`/api/v1/admin/feedback/${DISPUTE.id}`, {
      body: { status: 'actioned', note: 'Judges retuned' },
      options: { headers: { 'If-Match': '"v-dispute"' } },
    });
    await waitFor(() => expect(row.getByText(/Actioned since/)).toBeInTheDocument());
    expect(row.getByLabelText(/Note/, { selector: 'textarea' })).toHaveValue('Judges retuned');
    expect(row.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('clears the note by sending null when it is emptied', async () => {
    vi.mocked(apiClient.patch).mockResolvedValue({ ...GONE, statusNote: null });
    const { user } = setup();
    const row = rowOf(GONE.message);
    expect(row.getByText(/Triaged since/)).toBeInTheDocument();

    await user.clear(row.getByLabelText(/Note/, { selector: 'textarea' }));
    await user.click(row.getByRole('button', { name: 'Save' }));

    expect(apiClient.patch).toHaveBeenCalledWith(`/api/v1/admin/feedback/${GONE.id}`, {
      body: { status: 'triaged', note: null },
      options: { headers: { 'If-Match': '"v-gone"' } },
    });
  });

  it('leaves the note out when only the status changed, so the loaded copy is never written back', async () => {
    vi.mocked(apiClient.patch).mockResolvedValue({ ...GONE, status: 'actioned' });
    const { user } = setup();
    const row = rowOf(GONE.message);

    await user.selectOptions(row.getByLabelText('Status'), 'actioned');
    await user.click(row.getByRole('button', { name: 'Save' }));

    expect(apiClient.patch).toHaveBeenCalledWith(`/api/v1/admin/feedback/${GONE.id}`, {
      body: { status: 'actioned' },
      options: { headers: { 'If-Match': '"v-gone"' } },
    });
  });

  it('shows the route’s words when the report changed since the page loaded', async () => {
    vi.mocked(apiClient.patch).mockRejectedValue(
      new APIClientError(
        'This changed since you opened it. Reload to see the current version, then make your change again.',
        'STALE_RECORD',
        412
      )
    );
    const { user } = setup();
    const row = rowOf(GONE.message);

    await user.selectOptions(row.getByLabelText('Status'), 'actioned');
    await user.click(row.getByRole('button', { name: 'Save' }));

    expect(await row.findByText(/This changed since you opened it/)).toBeInTheDocument();
    // Read again, so the row can take the report as it now is.
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('takes the status and note of a newer read, so a draft of the old one is not sent with the new version', async () => {
    const { user, rerender } = (() => {
      const u = userEvent.setup();
      const r = render(<FeedbackPanel initial={LIST} filters={{}} />);
      return { user: u, rerender: r.rerender };
    })();
    // Another admin moved it and wrote a note; the page was read again.
    const moved = {
      ...DISPUTE,
      status: 'actioned' as const,
      statusNote: 'Fixed in 0.7',
      version: '"v2"',
    };
    rerender(<FeedbackPanel initial={{ ...LIST, reports: [moved, GONE] }} filters={{}} />);

    const row = rowOf(DISPUTE.message);
    expect(row.getByLabelText('Status')).toHaveValue('actioned');
    expect(row.getByLabelText(/Note/, { selector: 'textarea' })).toHaveValue('Fixed in 0.7');
    // Nothing of the admin's own to send.
    expect(row.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.selectOptions(row.getByLabelText('Status'), 'triaged');
    await user.click(row.getByRole('button', { name: 'Save' }));
    expect(apiClient.patch).toHaveBeenCalledWith(`/api/v1/admin/feedback/${DISPUTE.id}`, {
      body: { status: 'triaged' },
      options: { headers: { 'If-Match': '"v2"' } },
    });
  });

  it('does not read again for a refusal that is not about the version', async () => {
    vi.mocked(apiClient.patch).mockRejectedValue(
      new APIClientError('Feedback not found', 'NOT_FOUND', 404)
    );
    const { user } = setup();
    const row = rowOf(GONE.message);

    await user.selectOptions(row.getByLabelText('Status'), 'actioned');
    await user.click(row.getByRole('button', { name: 'Save' }));

    await row.findByText('Feedback not found');
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it('shows a refused save beside Save, and keeps what was typed', async () => {
    vi.mocked(apiClient.patch).mockRejectedValue(
      new APIClientError('Feedback not found', 'NOT_FOUND', 404)
    );
    const { user } = setup();
    const row = rowOf(DISPUTE.message);

    await user.selectOptions(row.getByLabelText('Status'), 'wont_do');
    await user.click(row.getByRole('button', { name: 'Save' }));

    expect(await row.findByText('Feedback not found')).toBeInTheDocument();
    expect(row.getByLabelText('Status')).toHaveValue('wont_do');
    expect(row.queryByText(/since/)).not.toBeInTheDocument();
  });

  it('does not take an answer that is not a report', async () => {
    vi.mocked(apiClient.patch).mockResolvedValue({ id: DISPUTE.id });
    const { user } = setup();
    const row = rowOf(DISPUTE.message);

    await user.selectOptions(row.getByLabelText('Status'), 'triaged');
    await user.click(row.getByRole('button', { name: 'Save' }));

    expect(await row.findByRole('alert')).toBeInTheDocument();
    expect(row.queryByText(/Triaged since/)).not.toBeInTheDocument();
  });
});

describe('calibration candidates (t-119)', () => {
  it('filters to candidates only, in the URL', async () => {
    const { user } = setup();
    const form = within(screen.getByRole('search', { name: 'Filter feedback' }));

    await user.selectOptions(form.getByLabelText(/Calibration/, { selector: 'select' }), 'yes');
    await user.click(form.getByRole('button', { name: 'Filter' }));

    expect(nav.push).toHaveBeenLastCalledWith('/admin/feedback?candidate=yes');
  });

  it('shows a candidate’s note, and says when its review is no longer shared', () => {
    setup({
      ...LIST,
      reports: [
        {
          ...DISPUTE,
          calibration: {
            note: 'Ethos should be mid, not low.',
            markedAt: '2026-11-29T09:00:00.000Z',
            stillShared: true,
          },
        },
        {
          ...GONE,
          calibration: {
            note: 'The rewrite judge was too kind.',
            markedAt: '2026-11-29T09:00:00.000Z',
            stillShared: false,
          },
        },
      ],
    });

    const shared = rowOf(DISPUTE.message);
    expect(shared.getByText('Calibration candidate')).toBeInTheDocument();
    expect(shared.getByText('Ethos should be mid, not low.')).toBeInTheDocument();
    expect(shared.queryByText(/No longer shared/)).not.toBeInTheDocument();
    expect(rowOf(GONE.message).getByText(/No longer shared/)).toBeInTheDocument();
  });
});
