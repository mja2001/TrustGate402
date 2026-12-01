import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../server.js';

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test server');
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test('demo/run blocks unverified rogue bot and settles Concordium-verified agent', async () => {
  const srv = await startTestServer();
  try {
    const blockedRes = await fetch(`${srv.baseUrl}/api/demo/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        personaId: 'rogue-scraper-bot',
        serviceId: 'complicart',
        protocol: 'mcp',
      }),
    });
    const blockedJson = (await blockedRes.json()) as { allowed: boolean; statusCode: number; reasonCode: string };
    assert.equal(blockedJson.allowed, false);
    assert.equal(blockedJson.statusCode, 403);
    assert.equal(blockedJson.reasonCode, 'MISSING_AGENT_CARD');

    const okRes = await fetch(`${srv.baseUrl}/api/demo/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        personaId: 'agent:concordium:alpha-buyer-01',
        serviceId: 'complicart',
        protocol: 'mcp',
      }),
    });
    const okJson = (await okRes.json()) as {
      allowed: boolean;
      statusCode: number;
      receipt?: { settled: boolean; amount: string };
      trace: Array<{ step: string }>;
    };
    assert.equal(okJson.allowed, true);
    assert.equal(okJson.statusCode, 200);
    assert.equal(okJson.receipt?.settled, true);
    assert.equal(okJson.receipt?.amount, '150000');
    assert.equal(okJson.trace.length, 5);
  } finally {
    await srv.close();
  }
});
