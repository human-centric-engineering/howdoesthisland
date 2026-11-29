/**
 * Tests: what the feedback scrub asks of the privacy registry (t-114).
 *
 * The runner runs only what is registered and merges overlapping spans under
 * the most specific type. So the scrub refuses to run without its two
 * detectors, and ignores every type a registered detector declares that it
 * does not replace, an app's own included. Replaced: the registry (what is
 * registered) and the runner (to see what it is asked).
 *
 * @see lib/app/feedback/erasure.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const registered = vi.hoisted(() => ({
  detectors: [] as Array<{ id: string; replacesCore?: string; entityTypes: string[] }>,
}));
vi.mock('@/lib/privacy/adapters/registry', () => ({
  getPrivacyAdapters: () => ({ detectors: registered.detectors }),
}));
const run = vi.hoisted(() => vi.fn(async () => ({ spans: [], failures: [] })));
vi.mock('@/lib/privacy/adapters/run', () => ({ runPrivacyDetectors: run }));

import { scrubIdentifyingDetails } from '@/lib/app/feedback/erasure';

const subject = { name: 'Alice Mercer', email: 'alice@example.com' };

beforeEach(() => {
  run.mockClear();
  registered.detectors = [
    { id: 'core.rules', entityTypes: ['EMAIL', 'PHONE', 'UK_UTR'] },
    { id: 'core.known-values', entityTypes: ['PERSON', 'EMAIL'] },
  ];
});

describe('the scrub’s detectors', () => {
  it('throws, scanning nothing, when the known-values detector is not registered', async () => {
    registered.detectors = registered.detectors.filter((d) => d.id !== 'core.known-values');

    await expect(scrubIdentifyingDetails('Alice Mercer here', subject)).rejects.toThrow(
      /no core\.known-values detector/
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('runs on an app detector that replaced a core one', async () => {
    registered.detectors[0] = {
      id: 'app.rules',
      replacesCore: 'core.rules',
      entityTypes: ['EMAIL'],
    };

    await scrubIdentifyingDetails('Alice Mercer here', subject);

    expect(run).toHaveBeenCalledOnce();
  });

  it('ignores every type it does not replace, an app detector’s own included', async () => {
    registered.detectors.push({ id: 'app.refs', entityTypes: ['CUSTOMER_REF'] });

    await scrubIdentifyingDetails('Alice Mercer here', subject);

    const ignored = (run.mock.calls[0] as unknown as [string, { ignoredEntityTypes: string[] }])[1]
      .ignoredEntityTypes;
    expect(ignored).toEqual(expect.arrayContaining(['CUSTOMER_REF', 'UK_UTR', 'DATE']));
    expect(ignored).not.toEqual(expect.arrayContaining(['PERSON']));
    expect(ignored.some((t) => ['PERSON', 'EMAIL', 'PHONE'].includes(t))).toBe(false);
  });
});
