export type TrustMode = 'demo' | 'testnet';

export interface AgentCapability {
  id: string;
  name: string;
  description: string;
  protocol: 'mcp' | 'a2a' | 'http';
}

export interface AgentPolicy {
  maxSpendPerCallMicroCcd: number;
  dailySpendCapMicroCcd: number;
  allowedProtocols: Array<'mcp' | 'a2a' | 'http'>;
}

/**
 * ERC-8004 Agent Card extended with Concordium CIS-8004 accountability fields.
 */
export interface AgentCard {
  schemaVersion: 'erc-8004/cis-8004-v1';
  agentId: string;
  name: string;
  description: string;
  version: string;
  network: string;
  cis8004TokenId?: string;
  registryContract?: string;
  verifiedByConcordium: boolean;
  ownerCommitment: string;
  paymentAddress: string;
  endpoints: {
    mcp?: string;
    a2a?: string;
    http?: string;
  };
  capabilities: AgentCapability[];
  policy: AgentPolicy;
  createdAt: string;
}

export interface ConcordiumZkClaims {
  verifiedHuman: boolean;
  ageAtLeast?: number;
  jurisdiction?: string;
  nonSanctioned?: boolean;
}

export interface ConcordiumZkProof {
  proofType: 'ConcordiumWeb3IdPresentationV1';
  badgeId: string;
  agentId: string;
  ownerCommitment: string;
  issuer: string;
  claims: ConcordiumZkClaims;
  nullifier: string;
  proofDigest: string;
  issuedAt: string;
  expiresAt: string;
}

export interface X402PaymentRequirement {
  scheme: 'exact';
  network: 'concordium:testnet' | 'concordium:mainnet';
  asset: 'CCD' | 'USDC';
  maxAmountRequired: string;
  payTo: string;
  resource: string;
  description: string;
  sponsoredGas: boolean;
  extra: {
    protocol: 'x402-concordium';
    package: '@x402/concordium';
    challengeId: string;
    expiresAt: string;
  };
}

export interface X402Challenge {
  x402Version: 2;
  accepts: X402PaymentRequirement[];
  error?: string;
}

export interface X402PaymentPayload {
  x402Version: 2;
  scheme: 'exact';
  network: 'concordium:testnet' | 'concordium:mainnet';
  challengeId: string;
  payerAddress: string;
  amount: string;
  asset: 'CCD' | 'USDC';
  signature: string;
  sponsoredGas: boolean;
  timestamp: string;
}

export interface X402PaymentReceipt {
  settled: boolean;
  network: 'concordium:testnet' | 'concordium:mainnet';
  txHash: string;
  explorerUrl?: string;
  payerAddress: string;
  payTo: string;
  amount: string;
  asset: 'CCD' | 'USDC';
  sponsoredGas: boolean;
  mode: TrustMode;
  settledAt: string;
}

export interface TrustPolicy {
  serviceName: string;
  resource: string;
  payToAddress: string;
  requireAgentCard: boolean;
  requireVerifiedHuman: boolean;
  minHumanAge?: number;
  allowedJurisdictions?: string[];
  blockedJurisdictions?: string[];
  requireNonSanctioned?: boolean;
  priceMicroCcd: number;
  allowUnverifiedWithSurcharge?: boolean;
  unverifiedSurchargeMultiplier?: number;
  mode?: TrustMode;
  facilitatorUrl?: string;
}

export type TraceStepStatus = 'passed' | 'failed' | 'challenged' | 'settled' | 'skipped';

export interface TrustTraceStep {
  step:
    | 'erc8004_discovery'
    | 'concordium_zk_badge'
    | 'x402_challenge'
    | 'x402_settlement'
    | 'mcp_a2a_execution';
  title: string;
  status: TraceStepStatus;
  durationMs: number;
  summary: string;
  details?: Record<string, unknown>;
}

export interface TrustEvaluationInput {
  agentId?: string;
  agentCard?: AgentCard;
  zkProof?: ConcordiumZkProof;
  paymentHeader?: string;
  protocol?: 'mcp' | 'a2a' | 'http';
}

export interface TrustEvaluationResult {
  allowed: boolean;
  statusCode: 200 | 402 | 403;
  headers: Record<string, string>;
  error?: string;
  reasonCode?:
    | 'MISSING_AGENT_CARD'
    | 'INVALID_AGENT_CARD'
    | 'UNVERIFIED_SYBIL_BLOCKED'
    | 'ZK_PROOF_INVALID'
    | 'ZK_POLICY_FAILED'
    | 'PAYMENT_REQUIRED'
    | 'PAYMENT_INVALID'
    | 'SPEND_CAP_EXCEEDED'
    | 'ALLOWED';
  challenge?: X402Challenge;
  receipt?: X402PaymentReceipt;
  effectivePriceMicroCcd: number;
  trace: TrustTraceStep[];
}
