import { createHmac, timingSafeEqual } from 'crypto';
import { randomUUID } from 'crypto';
import { MoneyMovement, PaymentProvider, ProviderEvent, ProviderResult } from './payment-provider';

/** Signature HMAC-SHA256 en hexadécimal, envoyée dans l'en-tête `x-signature`. */
export function signBody(secret: string, body: Buffer | string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

/**
 * Simulateur d'agrégateur pour le développement et les tests.
 * Toutes les opérations restent « pending » ; on les termine en appelant
 * le webhook (POST /payments/webhook) avec un corps signé, ou via
 * POST /sandbox/settle en développement.
 */
export class SandboxProvider implements PaymentProvider {
  readonly name = 'sandbox';
  readonly calls: { kind: 'collect' | 'payout'; movement: MoneyMovement }[] = [];

  constructor(private readonly webhookSecret: string) {}

  async collect(m: MoneyMovement): Promise<ProviderResult> {
    this.calls.push({ kind: 'collect', movement: m });
    return { providerRef: `sbx_${randomUUID()}`, status: 'pending' };
  }

  async payout(m: MoneyMovement): Promise<ProviderResult> {
    this.calls.push({ kind: 'payout', movement: m });
    return { providerRef: `sbx_${randomUUID()}`, status: 'pending' };
  }

  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): ProviderEvent {
    const given = String(headers['x-signature'] ?? '');
    const expected = signBody(this.webhookSecret, rawBody);
    const a = Buffer.from(given, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error('Signature de webhook invalide');
    const body = JSON.parse(rawBody.toString('utf8'));
    if (!body.reference || !['collection', 'payout'].includes(body.kind) || !['success', 'failed'].includes(body.status)) {
      throw new Error('Webhook mal formé');
    }
    return { reference: body.reference, kind: body.kind, status: body.status, reason: body.reason };
  }
}
