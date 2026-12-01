# TrustGate402

**ZK-Verified Accountability, ERC-8004 / CIS-8004 Agent Cards, and x402 Payments for MCP & A2A Agents on Concordium**

Built for the **Concordium Trusted Agents Hackathon** (Encode Club).

## What It Solves

Autonomous AI agents can now discover tools via **MCP** and **A2A** and pay per call via **x402**—but anonymous agents still create two critical blockers for real-world adoption:
1. **Sybil & Spam Flooding:** Anyone can spin up 1,000 anonymous bots to drain APIs or manipulate marketplaces.
2. **Compliance & Legal Accountability:** Merchants, financial vaults, and regulated APIs cannot let anonymous bots execute restricted actions without knowing a verified human stands behind the agent.

**TrustGate402** solves both in a single drop-in protocol handshake:
1. **ERC-8004 / CIS-8004 Discovery:** Resolves and validates the caller's Agent Card, owner commitment, and spend-cap policy.
2. **Verified by Concordium ZK Badge:** Verifies zero-knowledge proof claims (human backing, minimum age `21+`, allowed jurisdiction, non-sanctioned) with **zero PII leaked**.
3. **HTTP 402 Payment Required & `@x402/concordium` Settlement:** Issues an x402 challenge and verifies settlement (with sponsored testnet gas support) before executing the MCP tool or A2A task.

## Monorepo Structure

- `packages/core` (`@trustgate402/core`) — Reusable TypeScript SDK: ERC-8004/CIS-8004 registry & validator, Concordium ZK badge verifier, x402 challenge/settlement engine, `createTrustGateMiddleware`, and `guardMcpTool`.
- `apps/api` (`@trustgate402/api`) — Express API + gated MCP & A2A endpoints (`AlphaPulse`, `CompliCart`, `AuditSentinel`) + standalone stdio MCP server (`src/mcpServer.ts`).
- `apps/web` (`@trustgate402/web`) — Interactive split-screen **TrustGate402 Studio & Protocol Trace Inspector**, custom Agent Card & ZK Badge Minting tab, and Accountability Audit Ledger.

## Quickstart

```bash
npm install
npm run build
npm test
npm run dev
```

- Web Studio: `http://localhost:5173`
- API & A2A Discovery (`/.well-known/agent.json`): `http://localhost:4020`

## Switching to Live Concordium Testnet

Copy `.env.example` to `.env` and set:

```env
CONCORDIUM_MODE=testnet
CONCORDIUM_GRPC_HOST=grpc.testnet.concordium.com
CONCORDIUM_GRPC_PORT=20000
X402_FACILITATOR_URL=https://x402.testnet.concordium.com
X402_PAY_TO_ADDRESS=<your-concordium-testnet-address>
```
