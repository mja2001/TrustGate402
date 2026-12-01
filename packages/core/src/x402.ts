import crypto from 'node:crypto';
import {
  CCD_ASSET_IDENTIFIER,
  CONCORDIUM_TESTNET_CAIP2,
  getExplorerTxUrl,
} from '@x402/concordium';
import {
  TrustMode,
  TrustPolicy,
  X402Challenge,
  X402PaymentPayload,
  X402PaymentReceipt,
} from './types.js';

export const X402_HEADERS = {
  PAYMENT_REQUIRED: 'payment-required',
  PAYMENT_SIGNATURE: 'payment-signature',
  PAYMENT_RESPONSE: 'payment-response',
  LEGACY_X_PAYMENT: 'x-payment',
} as const;

export function encodeBase64Json(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
}

export function decodeBase64Json<T>(raw: string): T | null {
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      return JSON.parse(trimmed) as T;
    }
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

export function createX402Challenge(
  policy: TrustPolicy,
  effectivePriceMicroCcd: number,
  reason?: string
): X402Challenge {
  const challengeId = `x402-${crypto.randomBytes(8).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  return {
    x402Version: 2,
    error: reason ?? `Payment of ${effectivePriceMicroCcd} microCCD required via Concordium x402`,
    accepts: [
      {
        scheme: 'exact',
        network: CONCORDIUM_TESTNET_CAIP2 as 'concordium:testnet',
        asset: CCD_ASSET_IDENTIFIER as 'CCD',
        maxAmountRequired: String(effectivePriceMicroCcd),
        payTo: policy.payToAddress,
        resource: policy.resource,
        description: `${policy.serviceName} (${policy.resource})`,
        sponsoredGas: true,
        extra: {
          protocol: 'x402-concordium',
          package: '@x402/concordium',
          challengeId,
          expiresAt,
        },
      },
    ],
  };
}

export function signDemoX402Payment(
  challenge: X402Challenge,
  payerAddress: string
): { headerValue: string; payload: X402PaymentPayload } {
  const req = challenge.accepts[0];
  const timestamp = new Date().toISOString();
  const body = {
    x402Version: 2 as const,
    scheme: req.scheme,
    network: req.network,
    challengeId: req.extra.challengeId,
    payerAddress,
    amount: req.maxAmountRequired,
    asset: req.asset,
    sponsoredGas: req.sponsoredGas,
    timestamp,
  };

  const signature = crypto
    .createHash('sha256')
    .update(JSON.stringify(body))
    .digest('hex');

  const payload: X402PaymentPayload = {
    ...body,
    signature: `ccd-sig-${signature}`,
  };

  return {
    headerValue: encodeBase64Json(payload),
    payload,
  };
}

export async function verifyAndSettleX402Payment(params: {
  paymentHeader: string;
  policy: TrustPolicy;
  requiredAmountMicroCcd: number;
  mode?: TrustMode;
}): Promise<{ ok: boolean; receipt?: X402PaymentReceipt; error?: string }> {
  const payload = decodeBase64Json<X402PaymentPayload>(params.paymentHeader);
  if (!payload || payload.x402Version !== 2 || !payload.payerAddress || !payload.signature) {
    return { ok: false, error: 'Malformed x402 payment payload header' };
  }

  const paidAmount = Number(payload.amount);
  if (!Number.isFinite(paidAmount) || paidAmount < params.requiredAmountMicroCcd) {
    return {
      ok: false,
      error: `Insufficient x402 amount: got ${payload.amount}, required ${params.requiredAmountMicroCcd}`,
    };
  }

  const mode = params.mode ?? params.policy.mode ?? 'demo';

  if (mode === 'testnet' && params.policy.facilitatorUrl) {
    try {
      const res = await fetch(`${params.policy.facilitatorUrl.replace(/\/$/, '')}/settle`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          paymentPayload: payload,
          paymentRequirements: {
            scheme: 'exact',
            network: 'concordium:testnet',
            maxAmountRequired: String(params.requiredAmountMicroCcd),
            payTo: params.policy.payToAddress,
            resource: params.policy.resource,
          },
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        return { ok: false, error: `Concordium x402 facilitator rejected payment: ${text}` };
      }
      const settled = (await res.json()) as { transaction?: string; txHash?: string };
      const txHash =
        settled.txHash ??
        settled.transaction ??
        `0x${crypto.createHash('sha256').update(payload.signature).digest('hex')}`;
      return {
        ok: true,
        receipt: {
          settled: true,
          network: CONCORDIUM_TESTNET_CAIP2 as 'concordium:testnet',
          txHash,
          explorerUrl: getExplorerTxUrl(CONCORDIUM_TESTNET_CAIP2, txHash),
          payerAddress: payload.payerAddress,
          payTo: params.policy.payToAddress,
          amount: payload.amount,
          asset: payload.asset ?? (CCD_ASSET_IDENTIFIER as 'CCD'),
          sponsoredGas: true,
          mode: 'testnet',
          settledAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: `Failed reaching Concordium x402 facilitator: ${(err as Error).message}`,
      };
    }
  }

  const txHash = crypto
    .createHash('sha256')
    .update(`${payload.challengeId}:${payload.payerAddress}:${payload.amount}:${payload.signature}`)
    .digest('hex');

  return {
    ok: true,
    receipt: {
      settled: true,
      network: payload.network ?? (CONCORDIUM_TESTNET_CAIP2 as 'concordium:testnet'),
      txHash,
      explorerUrl: getExplorerTxUrl(payload.network ?? CONCORDIUM_TESTNET_CAIP2, txHash),
      payerAddress: payload.payerAddress,
      payTo: params.policy.payToAddress,
      amount: payload.amount,
      asset: payload.asset ?? (CCD_ASSET_IDENTIFIER as 'CCD'),
      sponsoredGas: payload.sponsoredGas ?? true,
      mode: 'demo',
      settledAt: new Date().toISOString(),
    },
  };
}
