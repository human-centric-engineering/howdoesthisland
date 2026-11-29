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
vi.mock('@/lib/auth/utils', () => ({ requireAuth: () => requireAuth() }));
vi.mock('@/lib/api/server-load', () => ({
  requireServerData: (path: string) => requireServerData(path),
}));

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

  it('refuses a list the API answered in another shape', async () => {
    requireServerData.mockResolvedValue({ data: [{ id: 1 }], meta: undefined });
    await expect(YourFeedbackPage()).rejects.toThrow();
  });
});
