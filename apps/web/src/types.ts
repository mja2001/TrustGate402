export type TrustTraceStep = {
  step: string;
  title: string;
  status: 'passed' | 'failed' | 'challenged' | 'settled' | 'skipped';
  durationMs: number;
  summary: string;
  details?: Record<string, unknown>;
};

export type AgentCard = {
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
  capabilities: Array<{
    id: string;
    name: string;
    description: string;
    protocol: 'mcp' | 'a2a' | 'http';
  }>;
  policy: {
    maxSpendPerCallMicroCcd: number;
    dailySpendCapMicroCcd: number;
    allowedProtocols: Array<'mcp' | 'a2a' | 'http'>;
  };
  createdAt: string;
};

export type Persona = {
  id: string;
  label: string;
  tag: 'verified' | 'partial' | 'unverified';
  summary: string;
  card?: AgentCard;
  zkProof?: {
    badgeId: string;
    claims: {
      verifiedHuman: boolean;
      ageAtLeast?: number;
      jurisdiction?: string;
      nonSanctioned?: boolean;
    };
    nullifier: string;
    proofDigest: string;
  };
};

export type ServicePolicyView = {
  id: string;
  serviceName: string;
  resource: string;
  payToAddress: string;
  requireAgentCard: boolean;
  requireVerifiedHuman: boolean;
  minHumanAge?: number;
  allowedJurisdictions?: string[];
  requireNonSanctioned?: boolean;
  priceMicroCcd: number;
};

export type DemoRunResult = {
  allowed: boolean;
  statusCode: number;
  reasonCode?: string;
  error?: string;
  challenge?: Record<string, unknown>;
  paymentPayload?: Record<string, unknown>;
  receipt?: {
    settled: boolean;
    network: string;
    txHash: string;
    payerAddress: string;
    payTo: string;
    amount: string;
    asset: string;
    sponsoredGas: boolean;
    mode: string;
    settledAt: string;
  };
  output?: Record<string, unknown>;
  trace: TrustTraceStep[];
  stats?: AuditStats;
};

export type AuditStats = {
  totalRequests: number;
  allowedCount: number;
  blockedSybilCount: number;
  totalSettledMicroCcd: number;
};

export type AuditEntry = {
  id: string;
  timestamp: string;
  serviceId: string;
  serviceName: string;
  agentId: string;
  protocol: string;
  statusCode: number;
  allowed: boolean;
  reasonCode: string;
  settledMicroCcd: number;
  txHash?: string;
  trace: TrustTraceStep[];
};
