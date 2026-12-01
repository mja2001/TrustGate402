import crypto from 'node:crypto';
import { ConcordiumZkClaims, ConcordiumZkProof, TrustPolicy } from './types.js';

const DEMO_SIGNING_SECRET = 'trustgate402-concordium-zk-verifier-v1';

export function computeZkProofDigest(payload: {
  badgeId: string;
  agentId: string;
  ownerCommitment: string;
  claims: ConcordiumZkClaims;
  nullifier: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  const canonical = JSON.stringify({
    badgeId: payload.badgeId,
    agentId: payload.agentId,
    ownerCommitment: payload.ownerCommitment,
    claims: {
      verifiedHuman: payload.claims.verifiedHuman,
      ageAtLeast: payload.claims.ageAtLeast ?? null,
      jurisdiction: payload.claims.jurisdiction ?? null,
      nonSanctioned: payload.claims.nonSanctioned ?? null,
    },
    nullifier: payload.nullifier,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
  });

  return crypto.createHmac('sha256', DEMO_SIGNING_SECRET).update(canonical).digest('hex');
}

export function createVerifiedConcordiumBadge(params: {
  agentId: string;
  ownerCommitment: string;
  claims: ConcordiumZkClaims;
  badgeId?: string;
  ttlHours?: number;
}): ConcordiumZkProof {
  const now = new Date();
  const expires = new Date(now.getTime() + (params.ttlHours ?? 24) * 3600 * 1000);
  const badgeId = params.badgeId ?? `ccd-badge-${crypto.randomBytes(6).toString('hex')}`;
  const nullifier = crypto
    .createHash('sha256')
    .update(`${params.ownerCommitment}:${params.agentId}:nullifier`)
    .digest('hex')
    .slice(0, 32);

  const issuedAt = now.toISOString();
  const expiresAt = expires.toISOString();

  const proofDigest = computeZkProofDigest({
    badgeId,
    agentId: params.agentId,
    ownerCommitment: params.ownerCommitment,
    claims: params.claims,
    nullifier,
    issuedAt,
    expiresAt,
  });

  return {
    proofType: 'ConcordiumWeb3IdPresentationV1',
    badgeId,
    agentId: params.agentId,
    ownerCommitment: params.ownerCommitment,
    issuer: 'Concordium Identity Provider (Testnet)',
    claims: params.claims,
    nullifier,
    proofDigest,
    issuedAt,
    expiresAt,
  };
}

export interface ZkVerificationResult {
  valid: boolean;
  policySatisfied: boolean;
  reason?: string;
  checkedPredicates: Record<string, boolean>;
}

export function verifyConcordiumBadge(
  proof: ConcordiumZkProof | undefined,
  expectedAgentId: string | undefined,
  policy: TrustPolicy
): ZkVerificationResult {
  if (!proof) {
    return {
      valid: false,
      policySatisfied: false,
      reason: 'Missing Verified by Concordium ZK proof presentation',
      checkedPredicates: { proofPresent: false },
    };
  }

  if (proof.proofType !== 'ConcordiumWeb3IdPresentationV1') {
    return {
      valid: false,
      policySatisfied: false,
      reason: `Unsupported ZK proofType: ${String(proof.proofType)}`,
      checkedPredicates: { validType: false },
    };
  }

  if (expectedAgentId && proof.agentId !== expectedAgentId) {
    return {
      valid: false,
      policySatisfied: false,
      reason: `ZK proof bound to agent "${proof.agentId}", does not match "${expectedAgentId}"`,
      checkedPredicates: { agentBinding: false },
    };
  }

  if (Date.parse(proof.expiresAt) <= Date.now()) {
    return {
      valid: false,
      policySatisfied: false,
      reason: 'ZK proof presentation has expired',
      checkedPredicates: { notExpired: false },
    };
  }

  const expectedDigest = computeZkProofDigest({
    badgeId: proof.badgeId,
    agentId: proof.agentId,
    ownerCommitment: proof.ownerCommitment,
    claims: proof.claims,
    nullifier: proof.nullifier,
    issuedAt: proof.issuedAt,
    expiresAt: proof.expiresAt,
  });

  if (proof.proofDigest !== expectedDigest) {
    return {
      valid: false,
      policySatisfied: false,
      reason: 'Cryptographic ZK proof digest verification failed',
      checkedPredicates: { cryptographicDigest: false },
    };
  }

  const checkedPredicates: Record<string, boolean> = {
    cryptographicDigest: true,
    notExpired: true,
    verifiedHuman: Boolean(proof.claims.verifiedHuman),
  };

  if (policy.requireVerifiedHuman && !proof.claims.verifiedHuman) {
    return {
      valid: true,
      policySatisfied: false,
      reason: 'Policy requires a Concordium-verified human owner',
      checkedPredicates,
    };
  }

  if (policy.minHumanAge !== undefined) {
    const meetsAge =
      typeof proof.claims.ageAtLeast === 'number' && proof.claims.ageAtLeast >= policy.minHumanAge;
    checkedPredicates[`ageAtLeast_${policy.minHumanAge}`] = meetsAge;
    if (!meetsAge) {
      return {
        valid: true,
        policySatisfied: false,
        reason: `ZK predicate failed: owner must prove age >= ${policy.minHumanAge}`,
        checkedPredicates,
      };
    }
  }

  if (policy.allowedJurisdictions && policy.allowedJurisdictions.length > 0) {
    const inAllowed =
      typeof proof.claims.jurisdiction === 'string' &&
      policy.allowedJurisdictions.includes(proof.claims.jurisdiction);
    checkedPredicates.allowedJurisdiction = inAllowed;
    if (!inAllowed) {
      return {
        valid: true,
        policySatisfied: false,
        reason: `ZK predicate failed: jurisdiction "${proof.claims.jurisdiction ?? 'unknown'}" not in [${policy.allowedJurisdictions.join(', ')}]`,
        checkedPredicates,
      };
    }
  }

  if (policy.blockedJurisdictions && policy.blockedJurisdictions.length > 0) {
    const notBlocked =
      !proof.claims.jurisdiction || !policy.blockedJurisdictions.includes(proof.claims.jurisdiction);
    checkedPredicates.notBlockedJurisdiction = notBlocked;
    if (!notBlocked) {
      return {
        valid: true,
        policySatisfied: false,
        reason: `ZK predicate failed: jurisdiction "${proof.claims.jurisdiction}" is restricted`,
        checkedPredicates,
      };
    }
  }

  if (policy.requireNonSanctioned) {
    const clean = proof.claims.nonSanctioned === true;
    checkedPredicates.nonSanctioned = clean;
    if (!clean) {
      return {
        valid: true,
        policySatisfied: false,
        reason: 'ZK predicate failed: non-sanctioned attestation is required',
        checkedPredicates,
      };
    }
  }

  return {
    valid: true,
    policySatisfied: true,
    checkedPredicates,
  };
}
