import { verifyConcordiumBadge } from './concordiumZk.js';
import { AgentRegistry, validateAgentCard } from './erc8004.js';
import {
  AgentCard,
  TrustEvaluationInput,
  TrustEvaluationResult,
  TrustPolicy,
  TrustTraceStep,
} from './types.js';
import {
  createX402Challenge,
  encodeBase64Json,
  verifyAndSettleX402Payment,
  X402_HEADERS,
} from './x402.js';

function elapsedSince(start: number): number {
  return Math.max(1, Math.round(performance.now() - start));
}

export async function evaluateTrustGate(
  input: TrustEvaluationInput,
  policy: TrustPolicy,
  registry?: AgentRegistry
): Promise<TrustEvaluationResult> {
  const trace: TrustTraceStep[] = [];
  let resolvedCard: AgentCard | undefined = input.agentCard;

  // Step 1: ERC-8004 / CIS-8004 Agent Card Discovery & Validation
  const step1Start = performance.now();
  if (!resolvedCard && input.agentId && registry) {
    resolvedCard = registry.resolve(input.agentId);
  }

  if (policy.requireAgentCard) {
    if (!resolvedCard) {
      trace.push({
        step: 'erc8004_discovery',
        title: 'ERC-8004 / CIS-8004 Agent Card Discovery',
        status: 'failed',
        durationMs: elapsedSince(step1Start),
        summary: `No registered ERC-8004/CIS-8004 Agent Card found for "${input.agentId ?? 'anonymous'}"`,
      });
      return {
        allowed: false,
        statusCode: 403,
        headers: {},
        reasonCode: 'MISSING_AGENT_CARD',
        error: 'Blocked: caller has no ERC-8004 / CIS-8004 Agent Card',
        effectivePriceMicroCcd: policy.priceMicroCcd,
        trace,
      };
    }

    const cardValidation = validateAgentCard(resolvedCard);
    if (!cardValidation.valid) {
      trace.push({
        step: 'erc8004_discovery',
        title: 'ERC-8004 / CIS-8004 Agent Card Discovery',
        status: 'failed',
        durationMs: elapsedSince(step1Start),
        summary: `Invalid Agent Card: ${cardValidation.errors.join('; ')}`,
        details: { errors: cardValidation.errors },
      });
      return {
        allowed: false,
        statusCode: 403,
        headers: {},
        reasonCode: 'INVALID_AGENT_CARD',
        error: `Invalid ERC-8004 Agent Card: ${cardValidation.errors.join('; ')}`,
        effectivePriceMicroCcd: policy.priceMicroCcd,
        trace,
      };
    }

    trace.push({
      step: 'erc8004_discovery',
      title: 'ERC-8004 / CIS-8004 Agent Card Discovery',
      status: 'passed',
      durationMs: elapsedSince(step1Start),
      summary: `Resolved ${resolvedCard.name} (${resolvedCard.cis8004TokenId ?? 'unminted'})`,
      details: {
        agentId: resolvedCard.agentId,
        cis8004TokenId: resolvedCard.cis8004TokenId,
        verifiedByConcordium: resolvedCard.verifiedByConcordium,
        ownerCommitment: resolvedCard.ownerCommitment,
        maxSpendPerCallMicroCcd: resolvedCard.policy.maxSpendPerCallMicroCcd,
      },
    });
  } else {
    trace.push({
      step: 'erc8004_discovery',
      title: 'ERC-8004 / CIS-8004 Agent Card Discovery',
      status: resolvedCard ? 'passed' : 'skipped',
      durationMs: elapsedSince(step1Start),
      summary: resolvedCard
        ? `Resolved optional Agent Card for ${resolvedCard.name}`
        : 'Optional Agent Card check skipped by service policy',
    });
  }

  // Step 2: Verified by Concordium ZK Badge & Compliance Predicates
  const step2Start = performance.now();
  const zkCheck = verifyConcordiumBadge(input.zkProof, resolvedCard?.agentId ?? input.agentId, policy);
  let effectivePriceMicroCcd = policy.priceMicroCcd;

  if (!zkCheck.valid || !zkCheck.policySatisfied) {
    if (policy.allowUnverifiedWithSurcharge && !policy.minHumanAge && !policy.allowedJurisdictions?.length) {
      const multiplier = policy.unverifiedSurchargeMultiplier ?? 10;
      effectivePriceMicroCcd = policy.priceMicroCcd * multiplier;
      trace.push({
        step: 'concordium_zk_badge',
        title: 'Verified by Concordium ZK Badge',
        status: 'failed',
        durationMs: elapsedSince(step2Start),
        summary: `${zkCheck.reason ?? 'Unverified agent'} — applying ${multiplier}x anti-bot surcharge (${effectivePriceMicroCcd} microCCD)`,
        details: {
          checkedPredicates: zkCheck.checkedPredicates,
          surchargeMultiplier: multiplier,
        },
      });
    } else {
      trace.push({
        step: 'concordium_zk_badge',
        title: 'Verified by Concordium ZK Badge',
        status: 'failed',
        durationMs: elapsedSince(step2Start),
        summary: zkCheck.reason ?? 'Concordium ZK verification failed',
        details: { checkedPredicates: zkCheck.checkedPredicates },
      });
      return {
        allowed: false,
        statusCode: 403,
        headers: {},
        reasonCode: zkCheck.valid ? 'ZK_POLICY_FAILED' : 'UNVERIFIED_SYBIL_BLOCKED',
        error: zkCheck.reason ?? 'Blocked: Verified by Concordium ZK Badge required',
        effectivePriceMicroCcd,
        trace,
      };
    }
  } else {
    trace.push({
      step: 'concordium_zk_badge',
      title: 'Verified by Concordium ZK Badge',
      status: 'passed',
      durationMs: elapsedSince(step2Start),
      summary: `Zero-knowledge proof verified (${Object.keys(zkCheck.checkedPredicates).length} predicates, 0 PII leaked)`,
      details: {
        badgeId: input.zkProof?.badgeId,
        nullifier: input.zkProof?.nullifier,
        checkedPredicates: zkCheck.checkedPredicates,
      },
    });
  }

  // Enforce Agent Card self-declared spend guardrail
  if (resolvedCard && effectivePriceMicroCcd > resolvedCard.policy.maxSpendPerCallMicroCcd) {
    trace.push({
      step: 'x402_challenge',
      title: 'x402 Payment Challenge & Spend Policy',
      status: 'failed',
      durationMs: 1,
      summary: `Price ${effectivePriceMicroCcd} microCCD exceeds Agent Card maxSpendPerCall (${resolvedCard.policy.maxSpendPerCallMicroCcd})`,
    });
    return {
      allowed: false,
      statusCode: 403,
      headers: {},
      reasonCode: 'SPEND_CAP_EXCEEDED',
      error: `Agent Card spend cap exceeded: ${effectivePriceMicroCcd} > ${resolvedCard.policy.maxSpendPerCallMicroCcd} microCCD`,
      effectivePriceMicroCcd,
      trace,
    };
  }

  // Step 3: x402 Payment Challenge when no payment header is attached
  const step3Start = performance.now();
  if (!input.paymentHeader) {
    const challenge = createX402Challenge(policy, effectivePriceMicroCcd);
    const encodedChallenge = encodeBase64Json(challenge);
    trace.push({
      step: 'x402_challenge',
      title: 'HTTP 402 Payment Required Challenge',
      status: 'challenged',
      durationMs: elapsedSince(step3Start),
      summary: `Issued x402 challenge for ${effectivePriceMicroCcd} microCCD (sponsored gas enabled)`,
      details: { challenge },
    });
    return {
      allowed: false,
      statusCode: 402,
      headers: {
        [X402_HEADERS.PAYMENT_REQUIRED]: encodedChallenge,
      },
      reasonCode: 'PAYMENT_REQUIRED',
      error: challenge.error,
      challenge,
      effectivePriceMicroCcd,
      trace,
    };
  }

  trace.push({
    step: 'x402_challenge',
    title: 'HTTP 402 Payment Required Challenge',
    status: 'passed',
    durationMs: elapsedSince(step3Start),
    summary: `Payment signature attached for ${effectivePriceMicroCcd} microCCD`,
  });

  // Step 4: x402 Settlement
  const step4Start = performance.now();
  const settlement = await verifyAndSettleX402Payment({
    paymentHeader: input.paymentHeader,
    policy,
    requiredAmountMicroCcd: effectivePriceMicroCcd,
  });

  if (!settlement.ok || !settlement.receipt) {
    const challenge = createX402Challenge(policy, effectivePriceMicroCcd, settlement.error);
    trace.push({
      step: 'x402_settlement',
      title: 'Concordium x402 Settlement',
      status: 'failed',
      durationMs: elapsedSince(step4Start),
      summary: settlement.error ?? 'x402 settlement failed',
    });
    return {
      allowed: false,
      statusCode: 402,
      headers: {
        [X402_HEADERS.PAYMENT_REQUIRED]: encodeBase64Json(challenge),
      },
      reasonCode: 'PAYMENT_INVALID',
      error: settlement.error,
      challenge,
      effectivePriceMicroCcd,
      trace,
    };
  }

  trace.push({
    step: 'x402_settlement',
    title: 'Concordium x402 Settlement',
    status: 'settled',
    durationMs: elapsedSince(step4Start),
    summary: `Settled ${settlement.receipt.amount} microCCD (tx: ${settlement.receipt.txHash.slice(0, 14)}...)`,
    details: { receipt: settlement.receipt },
  });

  return {
    allowed: true,
    statusCode: 200,
    headers: {
      [X402_HEADERS.PAYMENT_RESPONSE]: encodeBase64Json(settlement.receipt),
    },
    reasonCode: 'ALLOWED',
    receipt: settlement.receipt,
    effectivePriceMicroCcd,
    trace,
  };
}

export interface HttpLikeRequest {
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface HttpLikeResponse {
  status: (code: number) => HttpLikeResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  key: string
): string | undefined {
  const val = headers[key] ?? headers[key.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

/**
 * Drop-in Express/HTTP middleware enforcing ERC-8004 + Concordium ZK + x402.
 */
export function createTrustGateMiddleware(policy: TrustPolicy, registry?: AgentRegistry) {
  return async (
    req: HttpLikeRequest & { trustGate?: TrustEvaluationResult },
    res: HttpLikeResponse,
    next: () => void
  ) => {
    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const agentId =
      readHeader(req.headers, 'x-agent-id') ??
      (typeof bodyObj.agentId === 'string' ? bodyObj.agentId : undefined);
    const paymentHeader =
      readHeader(req.headers, X402_HEADERS.PAYMENT_SIGNATURE) ??
      readHeader(req.headers, X402_HEADERS.LEGACY_X_PAYMENT);

    const rawCard = readHeader(req.headers, 'x-agent-card');
    const rawProof = readHeader(req.headers, 'x-concordium-zk-proof');

    const evaluation = await evaluateTrustGate(
      {
        agentId,
        agentCard: rawCard
          ? (JSON.parse(rawCard) as AgentCard)
          : (bodyObj.agentCard as AgentCard | undefined),
        zkProof: rawProof
          ? (JSON.parse(rawProof) as TrustEvaluationInput['zkProof'])
          : (bodyObj.zkProof as TrustEvaluationInput['zkProof']),
        paymentHeader,
        protocol: 'http',
      },
      policy,
      registry
    );

    for (const [k, v] of Object.entries(evaluation.headers)) {
      res.setHeader(k, v);
    }

    if (!evaluation.allowed) {
      res.status(evaluation.statusCode).json({
        error: evaluation.error,
        reasonCode: evaluation.reasonCode,
        challenge: evaluation.challenge,
        trace: evaluation.trace,
      });
      return;
    }

    req.trustGate = evaluation;
    next();
  };
}

/**
 * Wraps an MCP tool execution handler with TrustGate402 accountability & x402 payment gating.
 */
export function guardMcpTool<TArgs extends Record<string, unknown>, TResult>(
  policy: TrustPolicy,
  registry: AgentRegistry | undefined,
  handler: (args: TArgs, trust: TrustEvaluationResult) => Promise<TResult>
) {
  return async (args: TArgs & { _trustGate?: TrustEvaluationInput }) => {
    const trustInput: TrustEvaluationInput = args._trustGate ?? {
      agentId: typeof args.agentId === 'string' ? args.agentId : undefined,
      protocol: 'mcp',
    };

    const evaluation = await evaluateTrustGate({ ...trustInput, protocol: 'mcp' }, policy, registry);
    if (!evaluation.allowed) {
      return {
        isError: true,
        statusCode: evaluation.statusCode,
        reasonCode: evaluation.reasonCode,
        error: evaluation.error,
        challenge: evaluation.challenge,
        trace: evaluation.trace,
      };
    }

    const result = await handler(args, evaluation);
    return {
      isError: false,
      statusCode: 200,
      data: result,
      receipt: evaluation.receipt,
      trace: evaluation.trace,
    };
  };
}
