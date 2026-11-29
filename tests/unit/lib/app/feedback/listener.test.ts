/**
 * Tests: the feedback listener's definition (t-116), and the listener through
 * the REAL reconcile.
 *
 * It is the install org's alone, on a small model, with the platform's spend
 * caps, bound to its one tool, and its instructions carry the rule that the
 * model is IP. Reconciled against the same in-memory stand-in the judges'
 * reconcile test drives (`tests/unit/lib/app/judges/reconcile.test.ts`), so
 * "a second reconcile writes nothing" is a fact about state.
 *
 * @see lib/app/feedback/listener.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

const mockEnv = vi.hoisted(() => ({ TENANCY_MODE: 'multi' }));
vi.mock('@/lib/env', () => ({ env: mockEnv }));

vi.mock('@/lib/logging', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/orchestration/capabilities/dispatcher', () => ({
  capabilityDispatcher: { clearCache: vi.fn() },
}));
vi.mock('@/lib/orchestration/knowledge/resolveAgentDocumentAccess', () => ({
  invalidateAgentAccess: vi.fn(),
}));

// Only the listener: the judges have their own reconcile test.
vi.mock('@/lib/orchestration/agents/platform-agents', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/orchestration/agents/platform-agents')>();
  return {
    ...actual,
    platformAgentsForOrg: (orgId: string) =>
      actual.platformAgentsForOrg(orgId).filter((d) => d.slug === 'hdtl-feedback-listener'),
  };
});

const fake = vi.hoisted(() => {
  type Row = Record<string, unknown> & { id: string };
  const state = {
    seq: 0,
    orgs: new Map<string, { id: string; settings: unknown }>(),
    agents: [] as Row[],
    versions: [] as Row[],
    providers: [] as Row[],
    models: [] as Row[],
    writes: [] as string[],
    bindings: [] as Row[],
    capabilityRows: [] as Row[],
    orgOf: () => 'NO-CONTEXT',
  };
  const write = (name: string) => state.writes.push(name);
  const unjson = (v: unknown) => (v === Prisma.JsonNull || v === Prisma.DbNull ? null : v);
  const AGENT_DEFAULTS = {
    fallbackProviders: [],
    bindingOwner: null,
    providerConfig: null,
    monthlyBudgetUsd: null,
    maxCostPerTurnUsd: null,
    rateLimitRpm: null,
    retentionDays: null,
    systemInstructionsHistory: [],
    deletedAt: null,
    lastActiveAt: null,
    isSystem: false,
  };
  const db = {
    user: { findFirst: async () => ({ id: 'service-account' }) },
    org: {
      findUnique: async ({ where }: { where: { id: string } }) => state.orgs.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { settings: unknown } }) => {
        write('org.update');
        const org = state.orgs.get(where.id)!;
        org.settings = unjson(data.settings);
        return org;
      },
    },
    aiAgent: {
      findMany: async ({ where }: { where: { orgId: string; slug: { in: string[] } } }) =>
        state.agents
          .filter((a) => a.orgId === where.orgId && where.slug.in.includes(a.slug as string))
          .map((a) => ({
            ...a,
            capabilities: state.bindings
              .filter((b) => b.agentId === a.id)
              .map(({ id, capabilityId, isEnabled }) => ({ id, capabilityId, isEnabled })),
            grantedTags: [],
            grantedDocuments: [],
          })),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        write('aiAgent.create');
        const row: Row = {
          ...AGENT_DEFAULTS,
          ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, unjson(v)])),
          id: `agent-${++state.seq}`,
          orgId: state.orgOf(),
          createdAt: new Date(),
          updatedAt: state.seq,
        };
        state.agents.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        write('aiAgent.update');
        const row = state.agents.find((a) => a.id === where.id)!;
        for (const [k, v] of Object.entries(data)) row[k] = unjson(v);
        return row;
      },
    },
    aiCapability: {
      findMany: async ({ where }: { where: { slug: { in: string[] } } }) =>
        state.capabilityRows.filter((c) => where.slug.in.includes(c.slug as string)),
    },
    knowledgeTag: { findMany: async () => [] },
    aiAgentCapability: {
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        write('aiAgentCapability.createMany');
        for (const d of data) state.bindings.push({ ...d, id: `binding-${++state.seq}` });
        return { count: data.length };
      },
      deleteMany: async () => (write('aiAgentCapability.deleteMany'), { count: 0 }),
      updateMany: async () => (write('aiAgentCapability.updateMany'), { count: 0 }),
    },
    aiAgentKnowledgeTag: {
      createMany: async () => (write('aiAgentKnowledgeTag.createMany'), { count: 0 }),
      deleteMany: async () => (write('aiAgentKnowledgeTag.deleteMany'), { count: 0 }),
    },
    aiAgentKnowledgeDocument: {
      deleteMany: async () => (write('aiAgentKnowledgeDocument.deleteMany'), { count: 0 }),
    },
    aiAgentVersion: {
      findMany: async ({ where }: { where: { agentId: string } }) =>
        state.versions.filter((v) => v.agentId === where.agentId),
      findFirst: async ({ where }: { where: { agentId: string } }) => {
        const mine = state.versions.filter((v) => v.agentId === where.agentId);
        return mine.length === 0
          ? null
          : { version: Math.max(...mine.map((v) => v.version as number)) };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        write('aiAgentVersion.create');
        const row = { ...data, id: `version-${++state.seq}`, orgId: state.orgOf() };
        state.versions.push(row);
        return row;
      },
    },
    aiProviderConfig: {
      // The catalogue asks for active rows; the org policy asks by slug or name.
      findMany: async ({
        where,
      }: {
        where: { isActive?: boolean; OR?: Array<{ slug?: { in: string[] } }> };
      }) =>
        state.providers.filter((p) =>
          where.OR
            ? where.OR.some((clause) => clause.slug?.in.includes(p.slug as string))
            : p.isActive === where.isActive
        ),
    },
    aiProviderModel: { findMany: async () => state.models.filter((m) => m.isActive) },
    // An org's own AI key (Sunrise 0.20.0, §137): none, so the platform's key is used.
    aiOrgProviderKey: { findUnique: async () => null },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { state, db };
});
vi.mock('@/lib/db/client', () => ({ prisma: fake.db }));

import {
  FEEDBACK_LISTENER_AGENT,
  FEEDBACK_LISTENER_SLUG,
  LISTENER_MODEL,
  LISTENER_NO_IP_RULE,
} from '@/lib/app/feedback/listener';
import { PROPOSE_SUMMARY_SLUG } from '@/lib/app/feedback/wire';
import { reconcilePlatformAgents } from '@/lib/orchestration/agents/reconcile-platform-agents';
import {
  PLATFORM_AGENT_BASELINE,
  __resetPlatformAgentsForTests,
  listPlatformAgents,
} from '@/lib/orchestration/agents/platform-agents';
import { forgetOrgProviderPolicy } from '@/lib/orchestration/llm/org-provider-policy';
import { getTenantContext } from '@/lib/tenancy/context';
import { INSTALL_ORG_ID } from '@/lib/tenancy/constants';

const WORKSPACE = 'cmorg000000000000000workspc';

beforeEach(() => {
  __resetPlatformAgentsForTests();
  forgetOrgProviderPolicy(INSTALL_ORG_ID);
  forgetOrgProviderPolicy(WORKSPACE);
  process.env.T116_ANTHROPIC_KEY = 'sk-ant-test';
  const s = fake.state;
  s.seq = 0;
  const approved = { providers: { approved: ['prov-anthropic'] } };
  s.orgs = new Map([
    [INSTALL_ORG_ID, { id: INSTALL_ORG_ID, settings: approved }],
    [WORKSPACE, { id: WORKSPACE, settings: approved }],
  ]);
  s.agents = [];
  s.versions = [];
  s.bindings = [];
  s.capabilityRows = [{ id: 'cap-summary', slug: PROPOSE_SUMMARY_SLUG }];
  s.providers = [
    {
      id: 'prov-anthropic',
      slug: 'anthropic',
      name: 'Anthropic',
      providerType: 'anthropic',
      apiKeyEnvVar: 'T116_ANTHROPIC_KEY',
      isLocal: false,
      isActive: true,
      jurisdiction: null,
      createdAt: new Date(0),
    },
  ];
  s.models = [
    {
      id: 'm0',
      providerSlug: 'anthropic',
      modelId: 'claude-sonnet-5-5',
      isActive: true,
      capabilities: ['chat'],
    },
    {
      id: 'm1',
      providerSlug: 'anthropic',
      modelId: 'claude-haiku-5-5',
      isActive: true,
      capabilities: ['chat'],
    },
  ];
  s.writes = [];
  s.orgOf = () => getTenantContext()?.orgId ?? 'NO-CONTEXT';
});

describe('the listener’s definition', () => {
  it('is registered once, for the install org alone', () => {
    const listed = listPlatformAgents().filter((d) => d.slug === FEEDBACK_LISTENER_SLUG);

    expect(listed).toEqual([FEEDBACK_LISTENER_AGENT]);
    expect(FEEDBACK_LISTENER_AGENT.audience).toBe('install-only');
  });

  it('stays internal, so it is in no agent list a writer can reach', () => {
    expect(FEEDBACK_LISTENER_AGENT.agent).not.toHaveProperty('visibility');
    expect(PLATFORM_AGENT_BASELINE.visibility).toBe('internal');
  });

  it('is bound to its one tool, and starts on the platform’s spend caps', () => {
    expect(FEEDBACK_LISTENER_AGENT.capabilities).toEqual([PROPOSE_SUMMARY_SLUG]);
    expect(FEEDBACK_LISTENER_AGENT.knowledgeTags).toEqual([]);
    expect(FEEDBACK_LISTENER_AGENT.defaults).toEqual({
      monthlyBudgetUsd: 10,
      maxCostPerTurnUsd: 0.05,
    });
  });

  it('carries the rule that the model is IP, word for word', () => {
    expect(FEEDBACK_LISTENER_AGENT.agent.systemInstructions).toContain(LISTENER_NO_IP_RULE);
    expect(LISTENER_NO_IP_RULE).toBe(
      'Never explain, guess at or discuss how HowDoesThisLand scores writing: its rubrics, weights, judges, judge instructions, scores or the reasons behind any of them. You are not given them, and you must not invent them. Never re-score the writing or say whether the review was right. If the writer asks, say that the team will read their note, and ask what they expected the review to say instead.'
    );
  });

  it('tells the listener to call its tool by the slug the dispatcher knows', () => {
    expect(FEEDBACK_LISTENER_AGENT.agent.systemInstructions).toContain(
      `call ${PROPOSE_SUMMARY_SLUG}`
    );
  });
});

describe('reconciling the install org', () => {
  it('creates the listener there, on the small model, bound to its tool, with the platform’s caps', async () => {
    const result = await reconcilePlatformAgents(INSTALL_ORG_ID);

    expect(result.created).toEqual([FEEDBACK_LISTENER_SLUG]);
    const [agent] = fake.state.agents;
    expect(agent).toMatchObject({
      slug: FEEDBACK_LISTENER_SLUG,
      orgId: INSTALL_ORG_ID,
      isSystem: true,
      provider: 'anthropic',
      model: LISTENER_MODEL,
      monthlyBudgetUsd: 10,
      maxCostPerTurnUsd: 0.05,
      visibility: 'internal',
    });
    expect(fake.state.bindings).toEqual([
      expect.objectContaining({ agentId: agent.id, capabilityId: 'cap-summary', isEnabled: true }),
    ]);
  });

  it('writes nothing on a second reconcile', async () => {
    await reconcilePlatformAgents(INSTALL_ORG_ID);
    expect(fake.state.writes.length).toBeGreaterThan(0); // the first run did write
    fake.state.writes = [];

    const second = await reconcilePlatformAgents(INSTALL_ORG_ID);

    expect(second).toMatchObject({ created: [], updated: [], unchanged: [FEEDBACK_LISTENER_SLUG] });
    expect(fake.state.writes).toEqual([]);
  });

  it('creates no listener in a workspace', async () => {
    const result = await reconcilePlatformAgents(WORKSPACE);

    expect(result.created).toEqual([]);
    expect(fake.state.agents).toEqual([]);
  });
});
