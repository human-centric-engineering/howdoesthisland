// @vitest-environment happy-dom

/**
 * Tests: the Your feedback page (t-115) reads the writer's reports from
 * `GET /api/v1/feedback` once and lists them.
 *
 * @see app/(protected)/settings/feedback/page.tsx
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const requireAuth = vi.fn();
const requireServerData = vi.fn();
const loadServerData = vi.fn();
const isMultiTenant = vi.fn(() => false);
vi.mock('@/lib/auth/utils', () => ({ requireAuth: () => requireAuth() }));
vi.mock('@/lib/api/server-load', () => ({
  requireServerData: (path: string) => requireServerData(path),
  loadServerData: (path: string) => loadServerData(path),
}));
vi.mock('@/lib/tenancy/context', () => ({ isMultiTenant: () => isMultiTenant() }));

import YourFeedbackPage from '@/app/(protected)/settings/feedback/page';
import { report } from '@/tests/unit/components/app/feedback/helpers';

describe('YourFeedbackPage', () => {
  it('reads the writer’s reports once and lists them', async () => {
    requireServerData.mockResolvedValue({
      data: [report({ message: 'First.' }), report({ id: 'fb_2', message: 'Second.' })],
      meta: undefined,
    });
    render(await YourFeedbackPage());

    expect(requireAuth).toHaveBeenCalled();
    expect(requireServerData).toHaveBeenCalledTimes(1);
    expect(requireServerData).toHaveBeenCalledWith('/api/v1/feedback');
    expect(screen.getByRole('heading', { name: 'Your feedback' })).toBeInTheDocument();
    expect(screen.getAllByTestId('feedback-row')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Send more feedback' })).toHaveAttribute(
      'href',
      '/feedback'
    );
  });

  it('reads the writer’s workspaces in a multi-workspace install, and links only where they are', async () => {
    isMultiTenant.mockReturnValue(true);
    requireServerData.mockResolvedValue({
      data: [report({ id: 'a', workspaceId: 'ws_b' })],
      meta: undefined,
    });
    loadServerData.mockResolvedValue({
      ok: true,
      data: {
        orgs: [
          { id: 'ws_a', name: 'Acme', status: 'ACTIVE', role: 'OWNER', active: true },
          { id: 'ws_b', name: 'Bravo', status: 'ACTIVE', role: 'MEMBER', active: false },
        ],
      },
      meta: undefined,
    });
    render(await YourFeedbackPage());
    expect(loadServerData).toHaveBeenCalledWith('/api/v1/orgs');
    expect(screen.getByTestId('feedback-row')).toHaveTextContent('The review is in Bravo');
  });

  it('links every review when the workspaces cannot be read', async () => {
    isMultiTenant.mockReturnValue(true);
    requireServerData.mockResolvedValue({
      data: [report({ id: 'a', workspaceId: 'ws_b' })],
      meta: undefined,
    });
    loadServerData.mockResolvedValue({ ok: false, failure: { kind: 'server' } });
    render(await YourFeedbackPage());
    expect(screen.getByRole('link', { name: 'The review it is about' })).toBeInTheDocument();
  });

  it('refuses a list the API answered in another shape', async () => {
    requireServerData.mockResolvedValue({ data: [{ id: 1 }], meta: undefined });
    await expect(YourFeedbackPage()).rejects.toThrow();
  });
});
