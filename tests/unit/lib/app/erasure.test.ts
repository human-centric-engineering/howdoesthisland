/**
 * Tests: the app's erasure seam (t-114).
 *
 * The suite pins `lib/app/erasure.ts` to Sunrise's empty default
 * (tests/setup.ts); this is the seam's own test, the one file besides the
 * guards that reads the real one (tests/unit/lib/app/defaults.test.ts).
 *
 * What the hook does is tested in tests/unit/lib/app/feedback/erasure.test.ts.
 *
 * @see lib/app/erasure.ts
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/app/erasure', (importOriginal) => importOriginal());

import { feedbackErasureHook } from '@/lib/app/feedback/erasure';
import {
  __resetErasureCleanupHooksForTests,
  getAppStaleWriters,
  getErasureCleanupHooks,
} from '@/lib/privacy/erasure-hooks';

describe('initAppErasureHooks', () => {
  it('registers the feedback scrub, to run inside the erasure transaction', () => {
    __resetErasureCleanupHooksForTests();

    const hooks = getErasureCleanupHooks();

    expect(hooks).toEqual([feedbackErasureHook]);
    expect(hooks[0]?.scrubInTransaction).toBeTypeOf('function');
    expect(hooks[0]?.cleanupExternal).toBeUndefined();
  });

  it('declares no stale writer: only the create path writes what the scrub rewrites', () => {
    __resetErasureCleanupHooksForTests();

    expect(getAppStaleWriters()).toEqual([]);
  });
});
