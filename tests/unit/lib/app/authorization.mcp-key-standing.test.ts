/**
 * Tests: lib/app/authorization.ts and the MCP key standing check (t-130).
 *
 * Sunrise 0.22.0 (t-1132) refuses an MCP key, on every request, unless its
 * creator could still mint it: `mcpKeyUserStanding` asks the authorization
 * policy as if for core's admin mint route (tier `org`). Our policy narrows
 * that face to platform admins, but a workspace's keys are minted on our own
 * route, which admits the workspace's OWNER or ADMIN. So the policy answers the
 * standing check with the default's rule, and only that check.
 *
 * These read the REAL seams (our policy and our admin-tier pages, not
 * tests/setup.ts's pins) and drive the REAL standing check and route admission, with the user and membership reads
 * mocked at Prisma:
 *
 * - a workspace OWNER and ADMIN keep their keys; a MEMBER's is refused;
 * - the control: the same OWNER asking the same route outside the MCP
 *   transport (a browser session) is still refused;
 * - an administer question under the `mcp-key` source that is not the mint
 *   route's shape (a switch required, or a resource named) keeps the narrowed
 *   answer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ORG_ADMIN_ROLE, ORG_OWNER_ROLE, DEFAULT_ORG_ROLE } from '@/lib/tenancy/roles';

// The seam under test is the real one, not tests/setup.ts's pin.
vi.mock('@/lib/app/authorization', (importOriginal) => importOriginal());
// And our real admin-tier seam: the branch needs the mint route to stay at the
// `org` tier, which closing its core section there would quietly undo.
vi.mock('@/lib/app/admin-tier', (importOriginal) => importOriginal());

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'multi' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

const db = vi.hoisted(() => ({ findUser: vi.fn(), findMembership: vi.fn() }));
vi.mock('@/lib/db/client', () => ({
  prisma: {
    user: { findUnique: db.findUser },
    orgMembership: { findUnique: db.findMembership },
    org: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/logging', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { mcpKeyUserStanding, MCP_KEY_MINT_ROUTE } from '@/lib/orchestration/mcp/auth';
import { adminRouteAdmits, tierScope } from '@/lib/auth/route-admission';
import {
  getAuthorizationPolicy,
  hasAppAuthorizationPolicy,
  __resetAuthorizationPolicyForTests,
  type AuthorizationPrincipal,
} from '@/lib/auth/authorization';
import { runAsOrg } from '@/lib/tenancy/context';
import type { OrgEntry } from '@/lib/tenancy/entry';

const WORKSPACE = 'cmorg00000000000workspace';

function creatorIs(orgRole: string) {
  db.findUser.mockResolvedValue({ role: 'USER' });
  db.findMembership.mockResolvedValue({ role: orgRole, org: { status: 'ACTIVE' } });
}

function owner(): AuthorizationPrincipal {
  return {
    userId: 'u1',
    role: 'USER',
    credential: 'session',
    orgId: WORKSPACE,
    orgRole: ORG_OWNER_ROLE,
  };
}

beforeEach(() => {
  mockEnv.TENANCY_MODE = 'multi';
  __resetAuthorizationPolicyForTests();
});

afterEach(() => {
  vi.clearAllMocks();
  __resetAuthorizationPolicyForTests();
});

describe('the MCP key standing check under our policy', () => {
  it('asks the mint route at the org tier under our own admin-tier seam', () => {
    // The branch matches `tier: 'org'`. If lib/app/admin-tier.ts closes the
    // core section holding the mint route, the tier drops, the branch stops
    // matching, and every workspace owner's key is refused. This fails first.
    expect(
      tierScope(MCP_KEY_MINT_ROUTE.tier, MCP_KEY_MINT_ROUTE.requires, MCP_KEY_MINT_ROUTE.pathname)
    ).toEqual({ tier: 'org' });
  });

  it('runs under our registered policy, not the default', () => {
    getAuthorizationPolicy();
    expect(hasAppAuthorizationPolicy()).toBe(true);
  });

  it('keeps a workspace OWNER’s key', async () => {
    creatorIs(ORG_OWNER_ROLE);
    await expect(mcpKeyUserStanding('u1', WORKSPACE)).resolves.toBe('ok');
  });

  it('keeps a workspace ADMIN’s key', async () => {
    creatorIs(ORG_ADMIN_ROLE);
    await expect(mcpKeyUserStanding('u1', WORKSPACE)).resolves.toBe('ok');
  });

  it('refuses a MEMBER’s key, who could not mint one on our route either', async () => {
    creatorIs(DEFAULT_ORG_ROLE);
    await expect(mcpKeyUserStanding('u1', WORKSPACE)).resolves.toEqual({
      refused: 'cannot-mint',
    });
  });

  it('control: the same OWNER asking the mint route from a browser session is refused', async () => {
    const entry: OrgEntry = { orgId: WORKSPACE, role: ORG_OWNER_ROLE, source: 'session' };
    await expect(adminRouteAdmits(owner(), entry, MCP_KEY_MINT_ROUTE)).resolves.toBe(false);
  });
});

describe('other administer questions under the mcp-key source keep the narrowed answer', () => {
  const askAsMcp = (fn: () => Promise<boolean>) =>
    runAsOrg(WORKSPACE, fn, { source: 'mcp-key', role: ORG_OWNER_ROLE });

  it('the mint route’s own shape admits the OWNER', async () => {
    await expect(
      askAsMcp(() => getAuthorizationPolicy().canAdminister(owner(), null, { tier: 'org' }))
    ).resolves.toBe(true);
  });

  it('refuses the OWNER when the question requires a switch', async () => {
    await expect(
      askAsMcp(() =>
        getAuthorizationPolicy().canAdminister(owner(), null, { tier: 'org', requires: 'x' })
      )
    ).resolves.toBe(false);
  });

  it('refuses the OWNER when the question names a resource', async () => {
    await expect(
      askAsMcp(() =>
        getAuthorizationPolicy().canAdminister(
          owner(),
          { kind: 'org', id: WORKSPACE, orgId: WORKSPACE },
          { tier: 'org' }
        )
      )
    ).resolves.toBe(false);
  });

  it('refuses the OWNER at the platform tier (no tier given)', async () => {
    await expect(
      askAsMcp(() => getAuthorizationPolicy().canAdminister(owner(), null, {}))
    ).resolves.toBe(false);
  });
});
