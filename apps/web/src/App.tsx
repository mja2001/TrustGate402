import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Bot,
  CheckCircle2,
  Code2,
  Coins,
  FileJson,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import { AuditEntry, AuditStats, DemoRunResult, Persona, ServicePolicyView } from './types';

type TabId = 'studio' | 'mint' | 'audit';

const SDK_SNIPPET = `import express from 'express';
import { createTrustGateMiddleware, guardMcpTool } from '@trustgate402/core';

const policy = {
  serviceName: 'CompliCart Regulated Execution',
  resource: '/api/services/complicart/execute',
  payToAddress: process.env.X402_PAY_TO_ADDRESS!,
  requireAgentCard: true,
  requireVerifiedHuman: true,
  minHumanAge: 21,
  allowedJurisdictions: ['CH', 'DE', 'GB', 'US'],
  priceMicroCcd: 150000, // 0.15 CCD settled via @x402/concordium
};

// 1. Protect any HTTP / A2A endpoint
app.post('/api/execute', createTrustGateMiddleware(policy, registry), handler);

// 2. Or protect any MCP tool handler
const safeTool = guardMcpTool(policy, registry, async (args, trust) => {
  return { ok: true, txHash: trust.receipt?.txHash };
});`;

export default function App() {
  const [tab, setTab] = useState<TabId>('studio');
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [services, setServices] = useState<ServicePolicyView[]>([]);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('agent:concordium:alpha-buyer-01');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('complicart');
  const [selectedProtocol, setSelectedProtocol] = useState<'mcp' | 'a2a' | 'http'>('mcp');
  const [autoPayX402, setAutoPayX402] = useState<boolean>(true);
  const [queryInput, setQueryInput] = useState<string>('CH-TBILL-VAULT-01');
  const [loading, setLoading] = useState<boolean>(false);
  const [runResult, setRunResult] = useState<DemoRunResult | null>(null);
  const [stats, setStats] = useState<AuditStats>({
    totalRequests: 0,
    allowedCount: 0,
    blockedSybilCount: 0,
    totalSettledMicroCcd: 0,
  });
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);

  // Custom Agent Mint Form
  const [mintName, setMintName] = useState('SwissTreasury Copilot');
  const [mintAge, setMintAge] = useState(21);
  const [mintJurisdiction, setMintJurisdiction] = useState('CH');
  const [mintVerifiedHuman, setMintVerifiedHuman] = useState(true);
  const [mintMaxSpend, setMintMaxSpend] = useState(300000);
  const [mintStatus, setMintStatus] = useState<string | null>(null);

  async function refreshAll() {
    const [agentsRes, servicesRes, auditRes] = await Promise.all([
      fetch('/api/agents').then((r) => r.json()),
      fetch('/api/services').then((r) => r.json()),
      fetch('/api/audit').then((r) => r.json()),
    ]);
    setPersonas(agentsRes.personas ?? []);
    setServices(servicesRes.services ?? []);
    if (auditRes.stats) setStats(auditRes.stats);
    if (auditRes.entries) setAuditEntries(auditRes.entries);
  }

  useEffect(() => {
    refreshAll().catch(console.error);
  }, []);

  const selectedPersona = useMemo(
    () => personas.find((p) => p.id === selectedPersonaId),
    [personas, selectedPersonaId]
  );

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId),
    [services, selectedServiceId]
  );

  async function runHandshake() {
    setLoading(true);
    try {
      const payload =
        selectedServiceId === 'alphapulse'
          ? { query: queryInput }
          : selectedServiceId === 'complicart'
            ? { asset: queryInput, amountUsd: 500 }
            : { target: queryInput };

      const res = await fetch('/api/demo/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          personaId: selectedPersonaId,
          serviceId: selectedServiceId,
          protocol: selectedProtocol,
          autoPayX402,
          payload,
        }),
      });
      const json = (await res.json()) as DemoRunResult;
      setRunResult(json);
      if (json.stats) setStats(json.stats);
      const auditRes = await fetch('/api/audit').then((r) => r.json());
      if (auditRes.entries) setAuditEntries(auditRes.entries);
    } finally {
      setLoading(false);
    }
  }

  async function handleMintCustomAgent(e: React.FormEvent) {
    e.preventDefault();
    setMintStatus(null);
    const slug = mintName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const agentId = `agent:concordium:${slug || 'custom'}-${Date.now().toString().slice(-4)}`;

    const card = {
      schemaVersion: 'erc-8004/cis-8004-v1' as const,
      agentId,
      name: mintName,
      description: `Custom Concordium agent (${mintJurisdiction}, ${mintAge}+)`,
      version: '1.0.0',
      network: 'concordium:testnet',
      cis8004TokenId: mintVerifiedHuman ? `cis8004:testnet:${Math.floor(1100 + Math.random() * 8800)}` : undefined,
      registryContract: '<9412,0>',
      verifiedByConcordium: mintVerifiedHuman,
      ownerCommitment: `0xccd_commit_${Math.random().toString(16).slice(2, 12)}`,
      paymentAddress: `4fConcordiumCustom${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      endpoints: {
        mcp: 'http://localhost:4020/api/mcp/call',
        a2a: 'http://localhost:4020/api/a2a/tasks/send',
      },
      capabilities: [
        {
          id: 'custom-exec',
          name: 'TrustGate402 Client',
          description: 'Custom verified agent persona',
          protocol: 'mcp' as const,
        },
      ],
      policy: {
        maxSpendPerCallMicroCcd: Number(mintMaxSpend),
        dailySpendCapMicroCcd: Number(mintMaxSpend) * 10,
        allowedProtocols: ['mcp' as const, 'a2a' as const, 'http' as const],
      },
      createdAt: new Date().toISOString(),
    };

    const res = await fetch('/api/agents/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        card,
        claims: {
          verifiedHuman: mintVerifiedHuman,
          ageAtLeast: Number(mintAge),
          jurisdiction: mintJurisdiction,
          nonSanctioned: mintJurisdiction !== 'KP',
        },
      }),
    });

    if (!res.ok) {
      const err = await res.json();
      setMintStatus(`Error: ${err.error ?? 'Failed to register agent'}`);
      return;
    }

    await refreshAll();
    setSelectedPersonaId(agentId);
    setMintStatus(`Registered ${mintName} (${agentId})! Switched active persona in Studio.`);
    setTab('studio');
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">TG</div>
          <div>
            <h1>TrustGate402</h1>
            <div className="brand-sub">
              Concordium ZK Accountability · ERC-8004 / CIS-8004 Agent Cards · x402 for MCP & A2A
            </div>
          </div>
        </div>
        <div className="pills">
          <span className="pill emerald">
            <BadgeCheck size={14} /> Verified by Concordium
          </span>
          <span className="pill cyan">
            <FileJson size={14} /> ERC-8004 / CIS-8004
          </span>
          <span className="pill amber">
            <Coins size={14} /> @x402/concordium
          </span>
        </div>
      </header>

      <section className="stats-row">
        <div className="stat-card">
          <div className="stat-label">Total Handshakes</div>
          <div className="stat-value">{stats.totalRequests}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Verified & Settled</div>
          <div className="stat-value" style={{ color: 'var(--emerald)' }}>
            {stats.allowedCount}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Sybil / Policy Blocked</div>
          <div className="stat-value" style={{ color: 'var(--rose)' }}>
            {stats.blockedSybilCount}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">x402 Settled (CCD)</div>
          <div className="stat-value" style={{ color: 'var(--cyan)' }}>
            {(stats.totalSettledMicroCcd / 1_000_000).toFixed(3)} CCD
          </div>
        </div>
      </section>

      <nav className="tabs">
        <button
          className={`tab-btn ${tab === 'studio' ? 'active' : ''}`}
          onClick={() => setTab('studio')}
        >
          <Terminal size={16} /> Live Handshake Studio
        </button>
        <button
          className={`tab-btn ${tab === 'mint' ? 'active' : ''}`}
          onClick={() => setTab('mint')}
        >
          <Bot size={16} /> Agent Card & ZK Badge Studio
        </button>
        <button
          className={`tab-btn ${tab === 'audit' ? 'active' : ''}`}
          onClick={() => setTab('audit')}
        >
          <Code2 size={16} /> Audit Ledger & SDK
        </button>
      </nav>

      {tab === 'studio' && (
        <div className="split-grid">
          {/* Left Pane: Caller & Target Configuration */}
          <div className="card">
            <h2 className="card-title">
              <span>1. Agent Caller & Target Endpoint</span>
              <span className="pill">{selectedProtocol.toUpperCase()}</span>
            </h2>

            <span className="section-label">Choose Agent Persona (Verified vs. Rogue Bot)</span>
            <div className="persona-list">
              {personas.map((p) => (
                <button
                  key={p.id}
                  className={`persona-item ${selectedPersonaId === p.id ? 'selected' : ''}`}
                  onClick={() => setSelectedPersonaId(p.id)}
                >
                  <div className="persona-head">
                    <span>{p.label}</span>
                    {p.tag === 'verified' && <span className="pill emerald">ZK Verified</span>}
                    {p.tag === 'partial' && <span className="pill amber">18+ Only</span>}
                    {p.tag === 'unverified' && <span className="pill rose">Unverified</span>}
                  </div>
                  <div className="persona-desc">{p.summary}</div>
                </button>
              ))}
            </div>

            <div className="form-grid">
              <div>
                <span className="section-label">Target Gated Service</span>
                <select
                  className="select"
                  value={selectedServiceId}
                  onChange={(e) => setSelectedServiceId(e.target.value)}
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.serviceName} ({s.priceMicroCcd / 1_000_000} CCD)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="section-label">Transport Protocol</span>
                <select
                  className="select"
                  value={selectedProtocol}
                  onChange={(e) => setSelectedProtocol(e.target.value as 'mcp' | 'a2a' | 'http')}
                >
                  <option value="mcp">MCP Tool Call</option>
                  <option value="a2a">A2A Task Delegation</option>
                  <option value="http">HTTP x402 API</option>
                </select>
              </div>
            </div>

            <span className="section-label">Request Payload Parameter</span>
            <input
              className="input"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Asset, query, or target repository..."
            />

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 12,
                fontSize: '0.84rem',
                color: 'var(--muted)',
              }}
            >
              <input
                type="checkbox"
                checked={autoPayX402}
                onChange={(e) => setAutoPayX402(e.target.checked)}
              />
              Auto-sign x402 payment challenge on HTTP 402 (sponsored testnet gas)
            </label>

            {selectedService && (
              <div className="code-box">
                {`Policy Requirements for ${selectedService.serviceName}:\n` +
                  `• ERC-8004 / CIS-8004 Card: ${selectedService.requireAgentCard ? 'Required' : 'Optional'}\n` +
                  `• Verified by Concordium Human: ${selectedService.requireVerifiedHuman ? 'Required' : 'Optional'}\n` +
                  `• Min Human Age (ZK): ${selectedService.minHumanAge ?? 'Any'}\n` +
                  `• Allowed Jurisdictions (ZK): ${selectedService.allowedJurisdictions?.join(', ') ?? 'Any'}\n` +
                  `• x402 Price: ${selectedService.priceMicroCcd} microCCD`}
              </div>
            )}

            <button className="primary-btn" onClick={runHandshake} disabled={loading}>
              <Play size={16} />
              {loading ? 'Executing Cryptographic Handshake...' : 'Execute Gated Request'}
            </button>

            {selectedPersona?.card && (
              <>
                <span className="section-label">Active ERC-8004 / CIS-8004 Agent Card</span>
                <div className="code-box">
                  {JSON.stringify(
                    {
                      agentId: selectedPersona.card.agentId,
                      cis8004TokenId: selectedPersona.card.cis8004TokenId,
                      ownerCommitment: selectedPersona.card.ownerCommitment,
                      maxSpendPerCallMicroCcd: selectedPersona.card.policy.maxSpendPerCallMicroCcd,
                      zkClaims: selectedPersona.zkProof?.claims,
                    },
                    null,
                    2
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right Pane: Live Protocol & Cryptographic Trace Inspector */}
          <div className="card">
            <h2 className="card-title">
              <span>2. Live Protocol & ZK Trace Inspector</span>
              {runResult && (
                <span className={`pill ${runResult.allowed ? 'emerald' : 'rose'}`}>
                  HTTP {runResult.statusCode} · {runResult.reasonCode}
                </span>
              )}
            </h2>

            {!runResult && (
              <div style={{ color: 'var(--muted)', fontSize: '0.88rem', lineHeight: 1.6 }}>
                Run a request on the left to watch the 5-stage TrustGate402 protocol pipeline in real time:
                <ol style={{ paddingLeft: 18 }}>
                  <li>ERC-8004 / CIS-8004 Agent Card resolution</li>
                  <li>Verified by Concordium ZK Badge & compliance predicate verification</li>
                  <li>HTTP 402 Payment Required challenge issuance</li>
                  <li>@x402/concordium signature & settlement receipt</li>
                  <li>MCP / A2A tool execution response</li>
                </ol>
              </div>
            )}

            {runResult && (
              <>
                <div className={`banner ${runResult.allowed ? 'ok' : 'err'}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {runResult.allowed ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
                    <span>
                      {runResult.allowed
                        ? `Verified & Settled! Tool output unlocked with 0 PII leaked.`
                        : runResult.error ?? `Blocked (${runResult.reasonCode})`}
                    </span>
                  </div>
                </div>

                <div className="trace-list">
                  {runResult.trace.map((step, i) => (
                    <div key={`${step.step}-${i}`} className={`trace-step ${step.status}`}>
                      <div className="trace-top">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                          {(step.status === 'passed' || step.status === 'settled') && (
                            <CheckCircle2 size={15} color="var(--emerald)" />
                          )}
                          {step.status === 'failed' && <XCircle size={15} color="var(--rose)" />}
                          {step.status === 'challenged' && (
                            <AlertTriangle size={15} color="var(--amber)" />
                          )}
                          {step.title}
                        </span>
                        <span className="pill">{step.durationMs}ms</span>
                      </div>
                      <div className="trace-summary">{step.summary}</div>
                      {step.details && (
                        <div className="code-box">{JSON.stringify(step.details, null, 2)}</div>
                      )}
                    </div>
                  ))}
                </div>

                {runResult.receipt && (
                  <>
                    <span className="section-label">x402 Settlement Receipt</span>
                    <div className="code-box">{JSON.stringify(runResult.receipt, null, 2)}</div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'mint' && (
        <div className="card" style={{ maxWidth: 760 }}>
          <h2 className="card-title">Register Custom ERC-8004 Card & Mint Concordium ZK Badge</h2>
          <p style={{ color: 'var(--muted)', fontSize: '0.86rem', marginTop: 0 }}>
            Test edge cases live: try minting an agent with age <code>18</code> or jurisdiction{' '}
            <code>KP</code> (sanctioned) and watch CompliCart reject it at the ZK predicate gate while
            revealing zero PII.
          </p>
          {mintStatus && <div className="banner ok">{mintStatus}</div>}

          <form onSubmit={handleMintCustomAgent}>
            <div className="form-grid">
              <div>
                <span className="section-label">Agent Name</span>
                <input
                  className="input"
                  value={mintName}
                  onChange={(e) => setMintName(e.target.value)}
                  required
                />
              </div>
              <div>
                <span className="section-label">Max Spend / Call (microCCD)</span>
                <input
                  className="input"
                  type="number"
                  value={mintMaxSpend}
                  onChange={(e) => setMintMaxSpend(Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <span className="section-label">ZK Claim: Minimum Age</span>
                <select
                  className="select"
                  value={mintAge}
                  onChange={(e) => setMintAge(Number(e.target.value))}
                >
                  <option value={21}>21+ (Passes all regulated policies)</option>
                  <option value={18}>18+ (Fails 21+ CompliCart policy)</option>
                </select>
              </div>
              <div>
                <span className="section-label">ZK Claim: Jurisdiction</span>
                <select
                  className="select"
                  value={mintJurisdiction}
                  onChange={(e) => setMintJurisdiction(e.target.value)}
                >
                  <option value="CH">CH — Switzerland (Allowed)</option>
                  <option value="DE">DE — Germany (Allowed)</option>
                  <option value="US">US — United States (Allowed)</option>
                  <option value="KP">KP — Restricted / Sanctioned</option>
                </select>
              </div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 14,
                fontSize: '0.85rem',
                color: 'var(--muted)',
              }}
            >
              <input
                type="checkbox"
                checked={mintVerifiedHuman}
                onChange={(e) => setMintVerifiedHuman(e.target.checked)}
              />
              Attach Verified by Concordium Human Backing (CIS-8004 Token)
            </label>

            <button className="primary-btn" type="submit">
              <BadgeCheck size={16} /> Register Agent Card & Issue ZK Badge
            </button>
          </form>
        </div>
      )}

      {tab === 'audit' && (
        <div className="split-grid">
          <div className="card">
            <h2 className="card-title">
              <span>Live Accountability Audit Ledger</span>
              <Activity size={16} color="var(--emerald)" />
            </h2>
            {auditEntries.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>
                No requests recorded yet. Execute a handshake in the Studio tab to populate the ledger.
              </p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Service</th>
                    <th>Status</th>
                    <th>Settled</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEntries.map((e) => (
                    <tr key={e.id}>
                      <td className="mono">{e.agentId}</td>
                      <td>{e.serviceId}</td>
                      <td>
                        <span className={`pill ${e.allowed ? 'emerald' : 'rose'}`}>
                          {e.statusCode} · {e.reasonCode}
                        </span>
                      </td>
                      <td className="mono">{e.settledMicroCcd}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2 className="card-title">Drop-in @trustgate402/core Middleware</h2>
            <p style={{ color: 'var(--muted)', fontSize: '0.84rem', marginTop: 0 }}>
              Any AI agent or API developer can enforce Concordium ZK accountability, ERC-8004/CIS-8004
              Agent Cards, and x402 payments in ~10 lines:
            </p>
            <div className="code-box">{SDK_SNIPPET}</div>
          </div>
        </div>
      )}
    </div>
  );
}
