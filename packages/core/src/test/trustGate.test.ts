import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentCard,
  AgentRegistry,
  createVerifiedConcordiumBadge,
  evaluateTrustGate,
  guardMcpTool,
  signDemoX402Payment,
  TrustPolicy,
} from '../index.js';

const verifiedCard: AgentCard = {
  schemaVersion: 'erc-8004/cis-8004-v1',
  agentId: 'agent:concordium:alpha-buyer-01',
  name: 'AlphaBuyer Concierge',
  description: 'Autonomous research and regulated procurement agent',
  version: '1.0.0',
  network: 'concordium:testnet',
  cis8004TokenId: 'cis8004:testnet:1042',
  registryContract: '<9412,0>',
  verifiedByConcordium: true,
  ownerCommitment: '0xccd_commit_7b9f2a10e4',
  paymentAddress: '4fTestnetConcordiumBuyerAddress1111111111111111111',
  endpoints: {
    mcp: 'http://localhost:4020/mcp',
    a2a: 'http://localhost:4020/a2a',
  },
  capabilities: [
    {
      id: 'market-research',
      name: 'Market Research Consumer',
      description: 'Queries paid x402 intelligence endpoints',
      protocol: 'mcp',
    },
  ],
  policy: {
    maxSpendPerCallMicroCcd: 500000,
    dailySpendCapMicroCcd: 5000000,
    allowedProtocols: ['mcp', 'a2a', 'http'],
  },
  createdAt: '2026-12-01T00:00:00.000Z',
};

const compliancePolicy: TrustPolicy = {
  serviceName: 'CompliCart Regulated Vault',
  resource: '/api/services/complicart/execute',
  payToAddress: '4fTestnetConcordiumMerchantAddress222222222222222',
  requireAgentCard: true,
  requireVerifiedHuman: true,
  minHumanAge: 21,
  allowedJurisdictions: ['CH', 'DE', 'GB', 'US'],
  requireNonSanctioned: true,
  priceMicroCcd: 150000,
};

test('blocks anonymous unverified rogue agent at ERC-8004 gate', async () => {
  const registry = new AgentRegistry([verifiedCard]);
  const res = await evaluateTrustGate({ agentId: 'rogue-bot-99' }, compliancePolicy, registry);

  assert.equal(res.allowed, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.reasonCode, 'MISSING_AGENT_CARD');
});

test('blocks verified human who fails ZK age predicate without leaking PII', async () => {
  const registry = new AgentRegistry([verifiedCard]);
  const underAgeProof = createVerifiedConcordiumBadge({
    agentId: verifiedCard.agentId,
    ownerCommitment: verifiedCard.ownerCommitment,
    claims: {
      verifiedHuman: true,
      ageAtLeast: 18,
      jurisdiction: 'DE',
      nonSanctioned: true,
    },
  });

  const res = await evaluateTrustGate(
    { agentId: verifiedCard.agentId, zkProof: underAgeProof },
    compliancePolicy,
    registry
  );

  assert.equal(res.allowed, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.reasonCode, 'ZK_POLICY_FAILED');
});

test('full handshake: ERC-8004 + ZK Badge -> 402 Challenge -> x402 Settlement -> 200 Allowed', async () => {
  const registry = new AgentRegistry([verifiedCard]);
  const validProof = createVerifiedConcordiumBadge({
    agentId: verifiedCard.agentId,
    ownerCommitment: verifiedCard.ownerCommitment,
    claims: {
      verifiedHuman: true,
      ageAtLeast: 21,
      jurisdiction: 'CH',
      nonSanctioned: true,
    },
  });

  // First call without payment -> 402 Payment Required
  const challengeRes = await evaluateTrustGate(
    { agentId: verifiedCard.agentId, zkProof: validProof },
    compliancePolicy,
    registry
  );
  assert.equal(challengeRes.allowed, false);
  assert.equal(challengeRes.statusCode, 402);
  assert.ok(challengeRes.challenge);

  // Sign x402 payment and retry
  const signed = signDemoX402Payment(challengeRes.challenge, verifiedCard.paymentAddress);
  const settledRes = await evaluateTrustGate(
    {
      agentId: verifiedCard.agentId,
      zkProof: validProof,
      paymentHeader: signed.headerValue,
    },
    compliancePolicy,
    registry
  );

  assert.equal(settledRes.allowed, true);
  assert.equal(settledRes.statusCode, 200);
  assert.ok(settledRes.receipt?.settled);
  assert.equal(settledRes.receipt?.amount, '150000');
});

test('guardMcpTool enforces TrustGate402 on MCP tool invocations', async () => {
  const registry = new AgentRegistry([verifiedCard]);
  const validProof = createVerifiedConcordiumBadge({
    agentId: verifiedCard.agentId,
    ownerCommitment: verifiedCard.ownerCommitment,
    claims: { verifiedHuman: true, ageAtLeast: 21, jurisdiction: 'GB', nonSanctioned: true },
  });

  const guardedTool = guardMcpTool<{ ticker: string }, { summary: string }>(
    compliancePolicy,
    registry,
    async (args) => ({ summary: `Verified execution for ${args.ticker}` })
  );

  const step1 = await guardedTool({
    ticker: 'CCD',
    _trustGate: { agentId: verifiedCard.agentId, zkProof: validProof },
  });
  assert.equal(step1.statusCode, 402);
  assert.ok(step1.challenge);

  const signed = signDemoX402Payment(step1.challenge, verifiedCard.paymentAddress);
  const step2 = await guardedTool({
    ticker: 'CCD',
    _trustGate: {
      agentId: verifiedCard.agentId,
      zkProof: validProof,
      paymentHeader: signed.headerValue,
    },
  });
  assert.equal(step2.statusCode, 200);
  assert.equal(step2.data?.summary, 'Verified execution for CCD');
});
