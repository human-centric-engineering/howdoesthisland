// @vitest-environment happy-dom

/**
 * Tests: the Insights page's one date range (t-123). Choosing a range is one
 * navigation to the page with it in the URL, which re-reads every section
 * at once; a range the API would refuse is said so and goes nowhere.
 *
 * @see components/app/admin/insights/range-form.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { RangeForm } from '@/components/app/admin/insights/range-form';

const RANGE = { from: '2026-11-01', to: '2026-11-30' };

beforeEach(() => {
  nav.push.mockReset();
  vi.useFakeTimers({ now: new Date('2026-11-30T15:00:00.000Z'), toFake: ['Date'] });
});

describe('RangeForm', () => {
  it('shows the range in use', () => {
    render(<RangeForm range={RANGE} problem={null} />);
    expect(screen.getByLabelText(/From/, { selector: 'input' })).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-30');
  });

  it('goes to the page with the chosen range, once', async () => {
    render(<RangeForm range={RANGE} problem={null} />);
    fireEvent.change(screen.getByLabelText(/From/, { selector: 'input' }), {
      target: { value: '2026-10-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith('/admin/insights?from=2026-10-01&to=2026-11-30');
  });

  it('goes to a quick range ending today, once', async () => {
    render(<RangeForm range={RANGE} problem={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith('/admin/insights?from=2026-11-24&to=2026-11-30');
  });

  it.each([
    ['the last day before the first', '2026-12-01', 'The last day comes on or after the first.'],
    ['more than 366 days', '2025-11-01', 'A range is at most 366 days.'],
    ['no first day', '', 'Choose a first and a last day.'],
  ])('says so, and goes nowhere, for %s', async (_label, from, message) => {
    render(<RangeForm range={RANGE} problem={null} />);
    fireEvent.change(screen.getByLabelText(/From/, { selector: 'input' }), {
      target: { value: from },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Date range' }));
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('says why the URL’s range was set aside', () => {
    render(<RangeForm range={RANGE} problem="A range is at most 366 days" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A range is at most 366 days. Showing the last 30 days instead.'
    );
  });

  it('on one workspace, goes to its drill-down and says its counts are exact', async () => {
    render(<RangeForm range={RANGE} problem={null} workspaceId="cmorg1" />);
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(nav.push).toHaveBeenCalledWith(
      '/admin/insights/workspaces/cmorg1?from=2026-11-24&to=2026-11-30'
    );
    await userEvent.click(screen.getByRole('button', { name: 'moreInformation' }));
    expect(await screen.findByText(/Counts here are exact/)).toBeInTheDocument();
    expect(screen.queryByText(/show as <5/)).toBeNull();
    expect(screen.queryByText(/The funnel/)).toBeNull();
  });
});
