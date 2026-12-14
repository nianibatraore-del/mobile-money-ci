import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Operator } from '../operators/operator';
import {
  MoneyMovement,
  MovementKind,
  PaymentProvider,
  ProviderError,
  ProviderResult,
  ProviderStatus,
  WebhookSignal,
} from './payment-provider';

/** Signature HMAC-SHA256 en hexadécimal, envoyée dans l'en-tête `x-signature`. */
export function signBody(secret: string, body: Buffer | string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Simulateur d'agrégateur pour le développement et les tests.
 * Les mouvements restent « pending » jusqu'à ce qu'on fixe leur statut avec `settle`
 * (route POST /sandbox/settle en développement), puis qu'un webhook ou la
 * vérification périodique le relise.
 */
export class SandboxProvider implements PaymentProvider {
  readonly calls: { kind: MovementKind; movement: MoneyMovement; providerRef: string }[] = [];
  private readonly statuses = new Map<string, ProviderStatus>();
  /** Pour les tests : fait échouer les prochains appels. */
  failNext: false | 'refused' | 'unreachable' | 'timeout' = false;

  constructor(
    private readonly webhookSecret: string,
    readonly name = 'sandbox',
    private readonly operators: Operator[] = Object.values(Operator),
  ) {}

  supports(_kind: MovementKind, operator: Operator): boolean {
    return this.operators.includes(operator);
  }

  async collect(m: MoneyMovement): Promise<ProviderResult> {
    return this.record('collect', m);
  }

  async payout(m: MoneyMovement): Promise<ProviderResult> {
    return this.record('payout', m);
  }

  async status(_kind: MovementKind, providerRef: string): Promise<ProviderStatus> {
    return this.statuses.get(providerRef) ?? 'pending';
  }

  /** Fixe le statut d'un mouvement, retrouvé par notre référence. Retourne son identifiant. */
  settle(reference: string, status: Exclude<ProviderStatus, 'pending'>): string {
    const call = [...this.calls].reverse().find((c) => c.movement.reference === reference);
    if (!call) throw new Error(`Mouvement inconnu du simulateur : ${reference}`);
    this.statuses.set(call.providerRef, status);
    return call.providerRef;
  }

  refOf(reference: string): string | undefined {
    return [...this.calls].reverse().find((c) => c.movement.reference === reference)?.providerRef;
  }

  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): WebhookSignal {
    if (!safeEqual(String(headers['x-signature'] ?? ''), signBody(this.webhookSecret, rawBody))) {
      throw new Error('Signature de webhook invalide');
    }
    const body = JSON.parse(rawBody.toString('utf8'));
    if (!['collect', 'payout'].includes(body.kind) || typeof body.providerRef !== 'string') throw new Error('Webhook mal formé');
    return { kind: body.kind, providerRef: body.providerRef };
  }

  private record(kind: MovementKind, m: MoneyMovement): ProviderResult {
    const mode = this.failNext;
    this.failNext = false;
    if (mode === 'refused') return { providerRef: `${this.name}_${randomUUID()}`, status: 'failed' };
    if (mode === 'unreachable') throw new ProviderError('connexion refusée', false);
    if (mode === 'timeout') throw new ProviderError('délai dépassé', 'unknown');
    const providerRef = `${this.name}_${randomUUID()}`;
    this.calls.push({ kind, movement: m, providerRef });
    return { providerRef, status: 'pending' };
  }
}
