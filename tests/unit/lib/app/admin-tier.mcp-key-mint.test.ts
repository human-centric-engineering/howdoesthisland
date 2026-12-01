/**
 * Tests: our admin-tier seam keeps core's MCP key mint route at the org tier
 * (t-130).
 *
 * Our policy (`lib/app/authorization.ts`) lets workspace owners keep their MCP
 * keys by recognising Sunrise's key standing check, which asks about core's
 * mint route at the `org` tier. If `lib/app/admin-tier.ts` closed the core
 * section that route sits in, the tier would drop, the policy would stop
 * recognising the check, and every workspace owner's key would be refused at
 * once. This reads our REAL admin-tier seam (not tests/setup.ts's pin), which
 * the escape guard allows a seam's own `admin-tier.<aspect>.test.ts` to do.
 */
import { describe, it, expect, vi } from 'vitest';

// The seam under test is the real one, not tests/setup.ts's pin.
vi.mock('@/lib/app/admin-tier', (importOriginal) => importOriginal());

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'multi' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));
vi.mock('@/lib/logging', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { MCP_KEY_MINT_ROUTE } from '@/lib/orchestration/mcp/auth';
import { tierScope } from '@/lib/auth/route-admission';

describe('core’s MCP key mint route under our admin-tier seam', () => {
  it('stays at the org tier, which the MCP key standing branch matches', () => {
    expect(
      tierScope(MCP_KEY_MINT_ROUTE.tier, MCP_KEY_MINT_ROUTE.requires, MCP_KEY_MINT_ROUTE.pathname)
    ).toEqual({ tier: 'org' });
  });
});
