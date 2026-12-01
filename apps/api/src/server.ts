import cors from 'cors';
import express from 'express';
import {
  AgentCard,
  ConcordiumZkProof,
  createTrustGateMiddleware,
  createVerifiedConcordiumBadge,
  evaluateTrustGate,
  guardMcpTool,
  signDemoX402Payment,
  TrustEvaluationResult,
  TrustTraceStep,
} from '@trustgate402/core';
import { AuditLedger } from './audit.js';
import { createSeededRegistryAndPersonas, SeededPersona, SERVICE_POLICIES } from './fixtures.js';
import { executeServiceBusinessLogic } from './services.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const { registry, personas } = createSeededRegistryAndPersonas();
  const personaMap = new Map<string, SeededPersona>(personas.map((p) => [p.id, p]));
  const ledger = new AuditLedger();

  const mcpTools = {
    alphapulse_query: guardMcpTool<{ query?: string }, Record<string, unknown>>(
      SERVICE_POLICIES.alphapulse,
      registry,
      async (args, trust) =>
        executeServiceBusinessLogic(
          'alphapulse',
          args,
          trust.receipt?.payerAddress ?? 'verified-agent'
        )
    ),
    complicart_execute: guardMcpTool<{ asset?: string; amountUsd?: number }, Record<string, unknown>>(
      SERVICE_POLICIES.complicart,
      registry,
      async (args, trust) =>
        executeServiceBusinessLogic(
          'complicart',
          args,
          trust.receipt?.payerAddress ?? 'verified-agent'
        )
    ),
    auditsentinel_triage: guardMcpTool<{ target?: string }, Record<string, unknown>>(
      SERVICE_POLICIES.a2a_auditor,
      registry,
      async (args, trust) =>
        executeServiceBusinessLogic(
          'a2a_auditor',
          args,
          trust.receipt?.payerAddress ?? 'verified-agent'
        )
    ),
  };

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'TrustGate402 API',
      mode: process.env.CONCORDIUM_MODE ?? 'demo',
      network: 'concordium:testnet',
    });
  });

  // Standard A2A Well-Known Agent Card Discovery
  app.get('/.well-known/agent.json', (_req, res) => {
    res.json({
      schemaVersion: 'erc-8004/cis-8004-v1',
      name: 'TrustGate402 Marketplace & Policy Gateway',
      description:
        'Concordium ZK-Verified, ERC-8004/CIS-8004 & x402 Payment-Gated MCP/A2A Hub',
      url: 'http://localhost:4020',
      capabilities: {
        streaming: false,
        x402Payments: true,
        concordiumZkVerification: true,
        cis8004Registry: true,
      },
      services: Object.entries(SERVICE_POLICIES).map(([id, policy]) => ({
        id,
        name: policy.serviceName,
        resource: policy.resource,
        priceMicroCcd: policy.priceMicroCcd,
        minHumanAge: policy.minHumanAge ?? null,
        allowedJurisdictions: policy.allowedJurisdictions ?? null,
      })),
    });
  });

  app.get('/api/services', (_req, res) => {
    res.json({
      services: Object.entries(SERVICE_POLICIES).map(([id, policy]) => ({
        id,
        ...policy,
      })),
    });
  });

  app.get('/api/agents', (_req, res) => {
    res.json({
      agents: registry.list(),
      personas: Array.from(personaMap.values()),
    });
  });

  app.post('/api/agents/register', (req, res) => {
    const { card, claims } = req.body as {
      card?: AgentCard;
      claims?: {
        verifiedHuman: boolean;
        ageAtLeast?: number;
        jurisdiction?: string;
        nonSanctioned?: boolean;
      };
    };

    if (!card) {
      res.status(400).json({ error: 'card is required' });
      return;
    }

    const validation = registry.register(card);
    if (!validation.valid) {
      res.status(400).json({ error: 'Invalid Agent Card', details: validation.errors });
      return;
    }

    const zkProof = card.verifiedByConcordium
      ? createVerifiedConcordiumBadge({
          agentId: card.agentId,
          ownerCommitment: card.ownerCommitment,
          claims: claims ?? {
            verifiedHuman: true,
            ageAtLeast: 21,
            jurisdiction: 'CH',
            nonSanctioned: true,
          },
        })
      : undefined;

    const persona: SeededPersona = {
      id: card.agentId,
      label: `${card.name} (Custom)`,
      tag: card.verifiedByConcordium ? 'verified' : 'unverified',
      summary: card.description,
      card,
      zkProof,
    };
    personaMap.set(card.agentId, persona);

    res.status(201).json({ registered: true, persona });
  });

  app.post('/api/badges/issue', (req, res) => {
    const { agentId, ownerCommitment, claims } = req.body as {
      agentId: string;
      ownerCommitment: string;
      claims: {
        verifiedHuman: boolean;
        ageAtLeast?: number;
        jurisdiction?: string;
        nonSanctioned?: boolean;
      };
    };

    if (!agentId || !ownerCommitment || !claims) {
      res.status(400).json({ error: 'agentId, ownerCommitment, and claims are required' });
      return;
    }

    const proof = createVerifiedConcordiumBadge({
      agentId,
      ownerCommitment,
      claims,
    });

    const existing = personaMap.get(agentId);
    if (existing) {
      existing.zkProof = proof;
      existing.tag = claims.verifiedHuman ? 'verified' : 'unverified';
    }

    res.json({ proof });
  });

  // Real TrustGate-protected HTTP endpoints
  function toRecord(body: unknown): Record<string, unknown> {
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  }

  function resolveAgentId(req: express.Request): string {
    const body = toRecord(req.body);
    return (
      (req.headers['x-agent-id'] as string | undefined) ??
      (typeof body.agentId === 'string' ? body.agentId : undefined) ??
      'verified-agent'
    );
  }

  app.post(
    '/api/services/alphapulse/query',
    createTrustGateMiddleware(SERVICE_POLICIES.alphapulse, registry),
    (req, res) => {
      const trust = (req as express.Request & { trustGate: TrustEvaluationResult }).trustGate;
      const agentId = resolveAgentId(req);
      ledger.record({
        serviceId: 'alphapulse',
        serviceName: SERVICE_POLICIES.alphapulse.serviceName,
        agentId,
        protocol: 'http',
        evaluation: trust,
      });
      res.json({
        data: executeServiceBusinessLogic('alphapulse', toRecord(req.body), agentId),
        receipt: trust.receipt,
        trace: trust.trace,
      });
    }
  );

  app.post(
    '/api/services/complicart/execute',
    createTrustGateMiddleware(SERVICE_POLICIES.complicart, registry),
    (req, res) => {
      const trust = (req as express.Request & { trustGate: TrustEvaluationResult }).trustGate;
      const agentId = resolveAgentId(req);
      ledger.record({
        serviceId: 'complicart',
        serviceName: SERVICE_POLICIES.complicart.serviceName,
        agentId,
        protocol: 'http',
        evaluation: trust,
      });
      res.json({
        data: executeServiceBusinessLogic('complicart', toRecord(req.body), agentId),
        receipt: trust.receipt,
        trace: trust.trace,
      });
    }
  );

  // Real MCP Tool Listing & Invocation over HTTP
  app.get('/api/mcp/tools', (_req, res) => {
    res.json({
      tools: [
        {
          name: 'alphapulse_query',
          description: 'Query real-time Concordium & AI market intelligence (50,000 microCCD via x402)',
          requiresTrustGate: true,
        },
        {
          name: 'complicart_execute',
          description: 'Execute 21+ & jurisdiction-gated regulated transaction (150,000 microCCD via x402)',
          requiresTrustGate: true,
        },
        {
          name: 'auditsentinel_triage',
          description: 'Hire AuditSentinel A2A agent for smart contract / repo triage (100,000 microCCD via x402)',
          requiresTrustGate: true,
        },
      ],
    });
  });

  app.post('/api/mcp/call', async (req, res) => {
    const { toolName, args } = req.body as {
      toolName: keyof typeof mcpTools;
      args?: Record<string, unknown>;
    };
    const fn = mcpTools[toolName];
    if (!fn) {
      res.status(404).json({ error: `Unknown MCP tool "${String(toolName)}"` });
      return;
    }
    const result = await fn((args ?? {}) as never);
    res.status(result.statusCode).json(result);
  });

  // Real A2A Task Endpoint
  app.post(
    '/api/a2a/tasks/send',
    createTrustGateMiddleware(SERVICE_POLICIES.a2a_auditor, registry),
    (req, res) => {
      const trust = (req as express.Request & { trustGate: TrustEvaluationResult }).trustGate;
      const agentId = resolveAgentId(req);
      const body = toRecord(req.body);
      const params = toRecord(body.params);
      ledger.record({
        serviceId: 'a2a_auditor',
        serviceName: SERVICE_POLICIES.a2a_auditor.serviceName,
        agentId,
        protocol: 'a2a',
        evaluation: trust,
      });
      res.json({
        jsonrpc: '2.0',
        id: (body.id as string | number | undefined) ?? 'a2a-req-1',
        result: executeServiceBusinessLogic('a2a_auditor', params, agentId),
        receipt: trust.receipt,
        trace: trust.trace,
      });
    }
  );

  /**
   * Interactive Studio Orchestrator:
   * Executes the real two-step protocol handshake (Gate check -> 402 Challenge -> x402 Sign & Settle -> Tool Output)
   * and returns the complete cryptographic trace for the UI Inspector.
   */
  app.post('/api/demo/run', async (req, res) => {
    const {
      personaId,
      serviceId = 'complicart',
      protocol = 'mcp',
      autoPayX402 = true,
      customCard,
      customProof,
      payload = {},
    } = req.body as {
      personaId?: string;
      serviceId?: 'alphapulse' | 'complicart' | 'a2a_auditor';
      protocol?: 'mcp' | 'a2a' | 'http';
      autoPayX402?: boolean;
      customCard?: AgentCard;
      customProof?: ConcordiumZkProof;
      payload?: Record<string, unknown>;
    };

    const policy = SERVICE_POLICIES[serviceId];
    if (!policy) {
      res.status(400).json({ error: `Unknown serviceId: ${serviceId}` });
      return;
    }

    const persona = personaId ? personaMap.get(personaId) : undefined;
    const card = customCard ?? persona?.card;
    const zkProof = customProof ?? persona?.zkProof;
    const effectiveAgentId = card?.agentId ?? personaId ?? 'anonymous-bot';

    // Phase 1: Initial call without x402 payment header (discovers card, checks ZK, issues 402 if passed)
    const phase1 = await evaluateTrustGate(
      {
        agentId: effectiveAgentId,
        agentCard: card,
        zkProof,
        protocol,
      },
      policy,
      registry
    );

    if (phase1.statusCode === 403 || !phase1.challenge || !autoPayX402) {
      ledger.record({
        serviceId,
        serviceName: policy.serviceName,
        agentId: effectiveAgentId,
        protocol,
        evaluation: phase1,
      });
      res.json({
        allowed: false,
        statusCode: phase1.statusCode,
        reasonCode: phase1.reasonCode,
        error: phase1.error,
        challenge: phase1.challenge,
        trace: phase1.trace,
        stats: ledger.stats(),
      });
      return;
    }

    // Phase 2: Agent signs x402 payment using Concordium payment address and retries
    const payerAddress = card?.paymentAddress ?? '4fConcordiumFallbackPayerWallet';
    const signed = signDemoX402Payment(phase1.challenge, payerAddress);

    const phase2 = await evaluateTrustGate(
      {
        agentId: effectiveAgentId,
        agentCard: card,
        zkProof,
        paymentHeader: signed.headerValue,
        protocol,
      },
      policy,
      registry
    );

    const fullTrace: TrustTraceStep[] = [...phase2.trace];

    if (phase2.allowed) {
      const execStart = performance.now();
      const output = executeServiceBusinessLogic(serviceId, payload, effectiveAgentId);
      fullTrace.push({
        step: 'mcp_a2a_execution',
        title: `${protocol.toUpperCase()} Tool / Agent Execution`,
        status: 'passed',
        durationMs: Math.max(1, Math.round(performance.now() - execStart)),
        summary: `Executed ${policy.serviceName} after ZK & x402 settlement`,
        details: { output },
      });

      ledger.record({
        serviceId,
        serviceName: policy.serviceName,
        agentId: effectiveAgentId,
        protocol,
        evaluation: { ...phase2, trace: fullTrace },
      });

      res.json({
        allowed: true,
        statusCode: 200,
        reasonCode: 'ALLOWED',
        challenge: phase1.challenge,
        paymentPayload: signed.payload,
        receipt: phase2.receipt,
        output,
        trace: fullTrace,
        stats: ledger.stats(),
      });
      return;
    }

    ledger.record({
      serviceId,
      serviceName: policy.serviceName,
      agentId: effectiveAgentId,
      protocol,
      evaluation: phase2,
    });
    res.json({
      allowed: false,
      statusCode: phase2.statusCode,
      reasonCode: phase2.reasonCode,
      error: phase2.error,
      challenge: phase1.challenge,
      trace: phase2.trace,
      stats: ledger.stats(),
    });
  });

  app.get('/api/audit', (_req, res) => {
    res.json({
      stats: ledger.stats(),
      entries: ledger.list(),
    });
  });

  return app;
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, '/').endsWith('/server.js') ||
  process.argv[1]?.replace(/\\/g, '/').endsWith('/server.ts');

if (isDirectRun) {
  const port = Number(process.env.API_PORT ?? 4020);
  const app = createApp();
  app.listen(port, () => {
    console.log(`TrustGate402 API listening on http://localhost:${port}`);
  });
}
