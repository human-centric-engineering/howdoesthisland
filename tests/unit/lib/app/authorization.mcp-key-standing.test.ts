/**
 * Tests: lib/app/authorization.ts and the MCP key standing check (t-130, t-131).
 *
 * Sunrise refuses an MCP key, on every request, unless its creator may keep
 * using it (`mcpKeyUserStanding`). From 0.22.1 it asks the policy's
 * `canUseMcpKey` when the policy answers one (sunrise#1403), and ours does:
 * a workspace's keys are minted on our own route, which admits the
 * workspace's OWNER or ADMIN, while our `canAdminister` keeps core's admin
 * mint route to platform admins.
 *
 * These read the REAL seam (not tests/setup.ts's pin) and drive the REAL
 * standing check and route admission, with the user and membership reads
 * mocked at Prisma:
 *
 * - a workspace OWNER and ADMIN keep their keys; a MEMBER's is refused;
 * - a platform admin who is a MEMBER keeps theirs in the install org, and not
 *   in another workspace, where core withholds the platform role;
 * - with workspaces off, only a platform admin keeps a key;
 * - the control: the same OWNER asking core's mint route from a browser
 *   session is still refused;
 * - `canAdminister` no longer treats the `mcp-key` source specially: the old
 *   shape match (t-130) is gone.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ORG_ADMIN_ROLE, ORG_OWNER_ROLE, DEFAULT_ORG_ROLE } from '@/lib/tenancy/roles';

// The seam under test is the real one, not tests/setup.ts's pin.
vi.mock('@/lib/app/authorization', (importOriginal) => importOriginal());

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
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';
import { adminRouteAdmits } from '@/lib/auth/route-admission';
import {
  getAuthorizationPolicy,
  hasAppAuthorizationPolicy,
  __resetAuthorizationPolicyForTests,
  type AuthorizationPrincipal,
} from '@/lib/auth/authorization';
import { runAsOrg } from '@/lib/tenancy/context';
import type { OrgEntry } from '@/lib/tenancy/entry';

const WORKSPACE = 'cmorg00000000000workspace';

function creatorIs(orgRole: string, platformRole = 'USER') {
  db.findUser.mockResolvedValue({ role: platformRole });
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

  it('keeps a platform admin’s key in the install org, where they are a MEMBER', async () => {
    creatorIs(DEFAULT_ORG_ROLE, 'ADMIN');
    await expect(mcpKeyUserStanding('u1', INSTALL_ORG_ID)).resolves.toBe('ok');
  });

  it('refuses a platform admin’s key in another workspace where they are a MEMBER', async () => {
    // Core withholds the platform role in any org but the install org (t-1032).
    creatorIs(DEFAULT_ORG_ROLE, 'ADMIN');
    await expect(mcpKeyUserStanding('u1', WORKSPACE)).resolves.toEqual({
      refused: 'cannot-mint',
    });
  });

  it('control: the same OWNER asking the mint route from a browser session is refused', async () => {
    const entry: OrgEntry = { orgId: WORKSPACE, role: ORG_OWNER_ROLE, source: 'session' };
    await expect(adminRouteAdmits(owner(), entry, MCP_KEY_MINT_ROUTE)).resolves.toBe(false);
  });
});

describe('the MCP key standing check with workspaces off', () => {
  beforeEach(() => {
    mockEnv.TENANCY_MODE = 'single';
  });

  it('keeps a platform admin’s key in the install org', async () => {
    db.findUser.mockResolvedValue({ role: 'ADMIN' });
    await expect(mcpKeyUserStanding('u1', INSTALL_ORG_ID)).resolves.toBe('ok');
  });

  it('refuses anyone else’s, as core’s admin mint route would', async () => {
    db.findUser.mockResolvedValue({ role: 'USER' });
    await expect(mcpKeyUserStanding('u1', INSTALL_ORG_ID)).resolves.toEqual({
      refused: 'cannot-mint',
    });
  });
});

describe('our canUseMcpKey asked directly', () => {
  it('refuses a question that names no org', async () => {
    await expect(getAuthorizationPolicy().canUseMcpKey?.(owner(), {})).resolves.toBe(false);
  });

  it('refuses an OWNER of a different workspace', async () => {
    await expect(
      getAuthorizationPolicy().canUseMcpKey?.(owner(), { org: 'cmorg00000000000elsewhere' })
    ).resolves.toBe(false);
  });
});

describe('canAdminister under the mcp-key source is the narrowed answer', () => {
  it('refuses the OWNER the mint route’s own question (the t-130 shape match is gone)', async () => {
    await expect(
      runAsOrg(
        WORKSPACE,
        () => getAuthorizationPolicy().canAdminister(owner(), null, { tier: 'org' }),
        { source: 'mcp-key', role: ORG_OWNER_ROLE }
      )
    ).resolves.toBe(false);
  });
});
