// @vitest-environment happy-dom

/**
 * A project's saved facts (t-109): the list, with where each came from;
 * editing a statement, changing a reach (with its help), and deleting.
 *
 * @see components/app/projects/project-facts.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiClient: { patch: vi.fn(), delete: vi.fn() },
}));

import { ProjectFacts } from '@/components/app/projects/project-facts';
import { apiClient, APIClientError } from '@/lib/api/client';
import type { FactWire } from '@/lib/app/coaching/wire';

function aFact(over: Partial<FactWire> = {}): FactWire {
  return {
    id: 'fact-1',
    statement: 'Harlow & Finch cut picking errors by 40%.',
    reach: 'project',
    fromProject: { id: 'proj-1', name: 'Launch' },
    source: 'coaching',
    sourceAssessmentId: 'a-1',
    savedAt: '2026-11-28T10:00:00.000Z',
    updatedAt: '2026-11-28T10:00:00.000Z',
    ...over,
  };
}

const ENDPOINT = '/api/v1/projects/proj-1/facts/fact-1';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiClient.patch).mockResolvedValue({});
  vi.mocked(apiClient.delete).mockResolvedValue({});
});

describe('ProjectFacts', () => {
  it('says so when no fact reaches the project', () => {
    render(<ProjectFacts projectId="proj-1" facts={[]} />);

    expect(screen.getByText(/No saved facts reach this project yet/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Saved facts' })).toBeNull();
  });

  it('lists each fact with its reach, naming the project it was saved in when it is another', () => {
    render(
      <ProjectFacts
        projectId="proj-1"
        facts={[
          aFact(),
          aFact({
            id: 'fact-2',
            statement: 'Our readers are ops managers.',
            reach: 'projects',
            fromProject: { id: 'proj-2', name: 'Help centre' },
          }),
          aFact({
            id: 'fact-3',
            statement: 'We are in Leeds.',
            reach: 'workspace',
            fromProject: null,
          }),
        ]}
      />
    );

    const rows = within(screen.getByRole('list', { name: 'Saved facts' })).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Harlow & Finch cut picking errors by 40%.');
    // Saved here: no origin line.
    expect(rows[0]).not.toHaveTextContent('Saved in');
    expect(rows[1]).toHaveTextContent('Saved in Help centre');
    expect(
      screen.getByRole('combobox', { name: 'Read by, for: Our readers are ops managers.' })
    ).toHaveTextContent('Every project');
    expect(
      screen.getByRole('combobox', { name: 'Read by, for: We are in Leeds.' })
    ).toHaveTextContent('Every review');
  });

  it('explains the reach options in the help beside the reach control', async () => {
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(screen.getByRole('button', { name: 'About who reads a fact' }));

    expect(await screen.findByText('Which reviews read a fact')).toBeInTheDocument();
    expect(screen.getByText(/reviews in this project only/)).toBeInTheDocument();
    expect(screen.getByText(/in a project or not/)).toBeInTheDocument();
  });

  it('changes a fact’s reach with one call, then refreshes', async () => {
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(screen.getByRole('combobox', { name: /^Read by, for:/ }));
    await user.click(screen.getByRole('option', { name: 'Every review' }));

    await waitFor(() =>
      expect(apiClient.patch).toHaveBeenCalledWith(ENDPOINT, { body: { reach: 'workspace' } })
    );
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('edits a statement, trimmed, and saves it', async () => {
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(screen.getByRole('button', { name: /^Edit:/ }));
    const box = screen.getByRole('textbox', { name: 'Fact' });
    await user.clear(box);
    await user.type(box, '  Harlow & Finch cut picking errors by 45%.  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(apiClient.patch).toHaveBeenCalledWith(ENDPOINT, {
        body: { statement: 'Harlow & Finch cut picking errors by 45%.' },
      })
    );
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Fact' })).toBeNull());
    expect(refresh).toHaveBeenCalled();
  });

  it('refuses an empty statement without a call, and Cancel puts the words back', async () => {
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(screen.getByRole('button', { name: /^Edit:/ }));
    await user.clear(screen.getByRole('textbox', { name: 'Fact' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/needs some words/);
    expect(apiClient.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Harlow & Finch cut picking errors by 40%.')).toBeInTheDocument();
  });

  it('deletes a fact, saying it goes for every review that reads it', async () => {
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(
      screen.getByRole('button', {
        name: 'Delete, for every review that reads it: Harlow & Finch cut picking errors by 40%.',
      })
    );

    await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith(ENDPOINT));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('shows a refused change beside the fact, and keeps the list as it was', async () => {
    vi.mocked(apiClient.delete).mockRejectedValue(
      new APIClientError('Fact not found', 'NOT_FOUND', 404)
    );
    const user = userEvent.setup();
    render(<ProjectFacts projectId="proj-1" facts={[aFact()]} />);

    await user.click(screen.getByRole('button', { name: /^Delete, for every review/ }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByText('Harlow & Finch cut picking errors by 40%.')).toBeInTheDocument();
  });
});
