import { AgentCard } from './types.js';

export interface AgentCardValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateAgentCard(card: unknown): AgentCardValidationResult {
  const errors: string[] = [];
  if (!card || typeof card !== 'object') {
    return { valid: false, errors: ['AgentCard must be a JSON object'] };
  }

  const c = card as Partial<AgentCard>;
  if (c.schemaVersion !== 'erc-8004/cis-8004-v1') {
    errors.push('schemaVersion must be "erc-8004/cis-8004-v1"');
  }
  if (!c.agentId || typeof c.agentId !== 'string') {
    errors.push('agentId is required');
  }
  if (!c.name || typeof c.name !== 'string') {
    errors.push('name is required');
  }
  if (!c.paymentAddress || typeof c.paymentAddress !== 'string') {
    errors.push('paymentAddress is required');
  }
  if (!c.ownerCommitment || typeof c.ownerCommitment !== 'string') {
    errors.push('ownerCommitment is required for CIS-8004 accountability');
  }
  if (!Array.isArray(c.capabilities) || c.capabilities.length === 0) {
    errors.push('capabilities must contain at least one capability');
  }
  if (!c.policy || typeof c.policy.maxSpendPerCallMicroCcd !== 'number') {
    errors.push('policy.maxSpendPerCallMicroCcd must be a number');
  }
  if (c.verifiedByConcordium && !c.cis8004TokenId) {
    errors.push('cis8004TokenId is required when verifiedByConcordium is true');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * In-memory + extensible ERC-8004 / CIS-8004 Agent Registry.
 * In testnet mode, this mirrors on-chain CIS-8004 lookups with local caching.
 */
export class AgentRegistry {
  private readonly cards = new Map<string, AgentCard>();

  constructor(initialCards: AgentCard[] = []) {
    for (const card of initialCards) {
      this.cards.set(card.agentId, card);
    }
  }

  register(card: AgentCard): AgentCardValidationResult {
    const validation = validateAgentCard(card);
    if (!validation.valid) {
      return validation;
    }
    this.cards.set(card.agentId, card);
    return validation;
  }

  resolve(agentId: string): AgentCard | undefined {
    return this.cards.get(agentId);
  }

  list(): AgentCard[] {
    return Array.from(this.cards.values());
  }
}
