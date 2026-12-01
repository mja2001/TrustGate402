import {
  AgentCard,
  AgentRegistry,
  ConcordiumZkProof,
  createVerifiedConcordiumBadge,
  TrustPolicy,
} from '@trustgate402/core';

export interface SeededPersona {
  id: string;
  label: string;
  tag: 'verified' | 'partial' | 'unverified';
  summary: string;
  card?: AgentCard;
  zkProof?: ConcordiumZkProof;
}

export const SERVICE_POLICIES: Record<string, TrustPolicy> = {
  alphapulse: {
    serviceName: 'AlphaPulse Market Intelligence MCP',
    resource: '/api/services/alphapulse/query',
    payToAddress: '4fConcordiumAlphaPulseProviderWallet11111111111111',
    requireAgentCard: true,
    requireVerifiedHuman: true,
    priceMicroCcd: 50000,
    mode: (process.env.CONCORDIUM_MODE as 'demo' | 'testnet') ?? 'demo',
    facilitatorUrl: process.env.X402_FACILITATOR_URL,
  },
  complicart: {
    serviceName: 'CompliCart Regulated Execution A2A',
    resource: '/api/services/complicart/execute',
    payToAddress: '4fConcordiumCompliCartMerchantWallet2222222222222',
    requireAgentCard: true,
    requireVerifiedHuman: true,
    minHumanAge: 21,
    allowedJurisdictions: ['CH', 'DE', 'GB', 'US', 'SG'],
    requireNonSanctioned: true,
    priceMicroCcd: 150000,
    mode: (process.env.CONCORDIUM_MODE as 'demo' | 'testnet') ?? 'demo',
    facilitatorUrl: process.env.X402_FACILITATOR_URL,
  },
  a2a_auditor: {
    serviceName: 'AuditSentinel A2A Specialist Agent',
    resource: '/api/a2a/tasks/send',
    payToAddress: '4fConcordiumAuditSentinelWallet33333333333333333',
    requireAgentCard: true,
    requireVerifiedHuman: true,
    requireNonSanctioned: true,
    priceMicroCcd: 100000,
    mode: (process.env.CONCORDIUM_MODE as 'demo' | 'testnet') ?? 'demo',
    facilitatorUrl: process.env.X402_FACILITATOR_URL,
  },
};

export function createSeededRegistryAndPersonas(): {
  registry: AgentRegistry;
  personas: SeededPersona[];
} {
  const proBuyerCard: AgentCard = {
    schemaVersion: 'erc-8004/cis-8004-v1',
    agentId: 'agent:concordium:alpha-buyer-01',
    name: 'AlphaBuyer Concierge',
    description: 'Verified autonomous research & regulated procurement agent backed by Concordium Web3 ID.',
    version: '1.2.0',
    network: 'concordium:testnet',
    cis8004TokenId: 'cis8004:testnet:1042',
    registryContract: '<9412,0>',
    verifiedByConcordium: true,
    ownerCommitment: '0xccd_human_commit_7b9f2a10e4',
    paymentAddress: '4fConcordiumVerifiedBuyer01WalletAAAAAAAAAAAAAAAA',
    endpoints: {
      mcp: 'http://localhost:4020/api/mcp/call',
      a2a: 'http://localhost:4020/api/a2a/tasks/send',
      http: 'http://localhost:4020',
    },
    capabilities: [
      {
        id: 'market-intel',
        name: 'On-chain Research Consumer',
        description: 'Queries x402-gated intelligence endpoints',
        protocol: 'mcp',
      },
      {
        id: 'regulated-exec',
        name: 'Compliance-Gated Executor',
        description: 'Presents ZK age & jurisdiction proofs for gated purchases',
        protocol: 'a2a',
      },
    ],
    policy: {
      maxSpendPerCallMicroCcd: 500000,
      dailySpendCapMicroCcd: 5000000,
      allowedProtocols: ['mcp', 'a2a', 'http'],
    },
    createdAt: '2026-12-01T09:00:00.000Z',
  };

  const juniorCard: AgentCard = {
    schemaVersion: 'erc-8004/cis-8004-v1',
    agentId: 'agent:concordium:junior-researcher-02',
    name: 'JuniorAnalyst Agent (18+ Only)',
    description: 'Human-backed agent whose owner proves 18+ in DE, but not 21+ for restricted vaults.',
    version: '1.0.0',
    network: 'concordium:testnet',
    cis8004TokenId: 'cis8004:testnet:1089',
    registryContract: '<9412,0>',
    verifiedByConcordium: true,
    ownerCommitment: '0xccd_human_commit_22c81f90ab',
    paymentAddress: '4fConcordiumJuniorAgent02WalletBBBBBBBBBBBBBBBBBB',
    endpoints: {
      mcp: 'http://localhost:4020/api/mcp/call',
      a2a: 'http://localhost:4020/api/a2a/tasks/send',
    },
    capabilities: [
      {
        id: 'market-intel',
        name: 'Research Consumer',
        description: 'Reads research feeds within a 200,000 microCCD cap',
        protocol: 'mcp',
      },
    ],
    policy: {
      maxSpendPerCallMicroCcd: 200000,
      dailySpendCapMicroCcd: 1000000,
      allowedProtocols: ['mcp', 'a2a'],
    },
    createdAt: '2026-12-01T09:15:00.000Z',
  };

  const proProof = createVerifiedConcordiumBadge({
    agentId: proBuyerCard.agentId,
    ownerCommitment: proBuyerCard.ownerCommitment,
    claims: {
      verifiedHuman: true,
      ageAtLeast: 21,
      jurisdiction: 'CH',
      nonSanctioned: true,
    },
    badgeId: 'ccd-badge-pro-1042',
    ttlHours: 72,
  });

  const juniorProof = createVerifiedConcordiumBadge({
    agentId: juniorCard.agentId,
    ownerCommitment: juniorCard.ownerCommitment,
    claims: {
      verifiedHuman: true,
      ageAtLeast: 18,
      jurisdiction: 'DE',
      nonSanctioned: true,
    },
    badgeId: 'ccd-badge-junior-1089',
    ttlHours: 72,
  });

  const registry = new AgentRegistry([proBuyerCard, juniorCard]);

  const personas: SeededPersona[] = [
    {
      id: proBuyerCard.agentId,
      label: 'AlphaBuyer Concierge (Verified 21+ CH)',
      tag: 'verified',
      summary: 'Registered CIS-8004 Agent Card + Concordium ZK proof (Human, 21+, CH, Non-sanctioned).',
      card: proBuyerCard,
      zkProof: proProof,
    },
    {
      id: juniorCard.agentId,
      label: 'JuniorAnalyst Agent (Verified 18+ DE)',
      tag: 'partial',
      summary: 'Passes AlphaPulse & A2A Auditor, but blocked by CompliCart 21+ ZK compliance policy.',
      card: juniorCard,
      zkProof: juniorProof,
    },
    {
      id: 'rogue-scraper-bot',
      label: 'Anonymous Rogue Bot (Unverified)',
      tag: 'unverified',
      summary: 'No ERC-8004 / CIS-8004 Card and no Concordium ZK Badge. Blocked at the trust gate.',
    },
  ];

  return { registry, personas };
}
