// @vitest-environment happy-dom

/**
 * Tests: the feedback dialog (t-115) opens a fresh form each time.
 *
 * @see components/app/feedback/feedback-dialog.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { FeedbackDialog } from '@/components/app/feedback/feedback-dialog';
import { feedbackFetch } from '@/tests/unit/components/app/feedback/helpers';

beforeEach(() => vi.stubGlobal('fetch', feedbackFetch({})));
afterEach(() => vi.unstubAllGlobals());

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open' }));

describe('FeedbackDialog', () => {
  it('closes on Cancel, and opens again on an empty note', async () => {
    render(
      <FeedbackDialog
        about={{ assessmentId: 'asm_1', section: 'verdict' }}
        kind="review"
        title="Feedback on the verdict"
        trigger={<button type="button">Open</button>}
      />
    );
    open();
    fireEvent.change(await screen.findByLabelText('Your note'), {
      target: { value: 'Half a thought' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    open();
    expect(await screen.findByLabelText('Your note')).toHaveValue('');
    expect(screen.getByRole('dialog', { name: 'Feedback on the verdict' })).toBeInTheDocument();
  });
});
