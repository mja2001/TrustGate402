import { TrustEvaluationResult, TrustTraceStep } from '@trustgate402/core';

export interface AuditEntry {
  id: string;
  timestamp: string;
  serviceId: string;
  serviceName: string;
  agentId: string;
  protocol: 'mcp' | 'a2a' | 'http';
  statusCode: number;
  allowed: boolean;
  reasonCode: string;
  settledMicroCcd: number;
  txHash?: string;
  trace: TrustTraceStep[];
}

export class AuditLedger {
  private readonly entries: AuditEntry[] = [];

  record(params: {
    serviceId: string;
    serviceName: string;
    agentId: string;
    protocol: 'mcp' | 'a2a' | 'http';
    evaluation: TrustEvaluationResult;
  }): AuditEntry {
    const entry: AuditEntry = {
      id: `aud-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      serviceId: params.serviceId,
      serviceName: params.serviceName,
      agentId: params.agentId,
      protocol: params.protocol,
      statusCode: params.evaluation.statusCode,
      allowed: params.evaluation.allowed,
      reasonCode: params.evaluation.reasonCode ?? 'UNKNOWN',
      settledMicroCcd: params.evaluation.receipt ? Number(params.evaluation.receipt.amount) : 0,
      txHash: params.evaluation.receipt?.txHash,
      trace: params.evaluation.trace,
    };

    this.entries.unshift(entry);
    if (this.entries.length > 100) {
      this.entries.length = 100;
    }
    return entry;
  }

  list(): AuditEntry[] {
    return this.entries;
  }

  stats() {
    let allowedCount = 0;
    let blockedSybilCount = 0;
    let totalSettledMicroCcd = 0;
    for (const e of this.entries) {
      if (e.allowed) {
        allowedCount += 1;
        totalSettledMicroCcd += e.settledMicroCcd;
      } else if (e.statusCode === 403) {
        blockedSybilCount += 1;
      }
    }
    return {
      totalRequests: this.entries.length,
      allowedCount,
      blockedSybilCount,
      totalSettledMicroCcd,
    };
  }
}
