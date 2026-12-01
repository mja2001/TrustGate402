import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { guardMcpTool } from '@trustgate402/core';
import { createSeededRegistryAndPersonas, SERVICE_POLICIES } from './fixtures.js';
import { executeServiceBusinessLogic } from './services.js';

/**
 * Standalone stdio MCP server showcasing TrustGate402 guarding MCP tools
 * with ERC-8004/CIS-8004 Agent Cards, Concordium ZK badges, and x402 payments.
 */
async function main() {
  const { registry } = createSeededRegistryAndPersonas();
  const server = new McpServer({
    name: 'trustgate402-mcp',
    version: '0.1.0',
  });

  const guardedAlpha = guardMcpTool<{ query?: string }, Record<string, unknown>>(
    SERVICE_POLICIES.alphapulse,
    registry,
    async (args, trust) =>
      executeServiceBusinessLogic(
        'alphapulse',
        args,
        trust.receipt?.payerAddress ?? 'verified-agent'
      )
  );

  server.tool('alphapulse_query', 'Query x402 + Concordium-ZK gated AlphaPulse intelligence', async (args) => {
    const result = await guardedAlpha((args ?? {}) as Record<string, unknown>);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      isError: result.isError,
    };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('TrustGate402 MCP server error:', err);
  process.exit(1);
});
