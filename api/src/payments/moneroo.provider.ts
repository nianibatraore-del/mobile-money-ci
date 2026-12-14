import { createHmac } from 'crypto';
import { Operator, toInternational } from '../operators/operator';
import { callProvider } from './http';
import {
  MoneyMovement,
  MovementKind,
  PaymentProvider,
  ProviderError,
  ProviderResult,
  ProviderStatus,
  WebhookSignal,
} from './payment-provider';
import { safeEqual } from './sandbox.provider';

export interface MonerooConfig {
  secretKey: string;
  webhookSecret: string;
  /** Page où Moneroo renvoie le client après paiement. */
  returnUrl: string;
  /** Moneroo exige un e-mail client : on en fabrique un technique si on n'en a pas. */
  customerEmailDomain: string;
  baseUrl?: string;
}

/** Codes Moneroo pour la Côte d'Ivoire (collecte et envoi). */
const METHOD: Record<Operator, string> = {
  [Operator.ORANGE]: 'orange_ci',
  [Operator.MTN]: 'mtn_ci',
  [Operator.MOOV]: 'moov_ci',
  [Operator.WAVE]: 'wave_ci',
};

/**
 * Adaptateur Moneroo (https://docs.moneroo.io).
 * Collecte : page de paiement Moneroo (`checkout_url`), méthode imposée.
 * Envoi : POST /v1/payouts/initialize.
 * Webhook : en-tête X-Moneroo-Signature = HMAC-SHA256 du corps brut ; le statut est revérifié par l'API.
 */
export class MonerooProvider implements PaymentProvider {
  readonly name = 'moneroo';
  private readonly base: string;

  constructor(private readonly cfg: MonerooConfig) {
    this.base = cfg.baseUrl ?? 'https://api.moneroo.io/v1';
  }

  supports(_kind: MovementKind, operator: Operator): boolean {
    return operator in METHOD;
  }

  private headers() {
    return { Authorization: `Bearer ${this.cfg.secretKey}` };
  }

  private customer(m: MoneyMovement) {
    return {
      email: `${m.msisdn}@${this.cfg.customerEmailDomain}`,
      first_name: 'Client',
      last_name: m.msisdn,
      phone: Number(toInternational(m.msisdn)),
      country: 'CI',
    };
  }

  async collect(m: MoneyMovement): Promise<ProviderResult> {
    const res = await callProvider(`${this.base}/payments/initialize`, {
      headers: this.headers(),
      json: {
        amount: m.amount,
        currency: 'XOF',
        description: m.description,
        return_url: this.cfg.returnUrl,
        customer: this.customer(m),
        methods: [METHOD[m.operator]],
        metadata: { reference: m.reference },
      },
    });
    if (!res?.data?.id) throw new ProviderError(`réponse sans identifiant : ${res?.message}`, false);
    return { providerRef: res.data.id, status: 'pending', checkoutUrl: res.data.checkout_url };
  }

  async payout(m: MoneyMovement): Promise<ProviderResult> {
    const res = await callProvider(`${this.base}/payouts/initialize`, {
      headers: this.headers(),
      json: {
        amount: m.amount,
        currency: 'XOF',
        description: m.description,
        method: METHOD[m.operator],
        customer: this.customer(m),
        recipient: { msisdn: toInternational(m.msisdn) },
        metadata: { reference: m.reference },
      },
    });
    if (!res?.data?.id) throw new ProviderError(`réponse sans identifiant : ${res?.message}`, 'unknown');
    return { providerRef: res.data.id, status: 'pending' };
  }

  async status(kind: MovementKind, providerRef: string): Promise<ProviderStatus> {
    const path = kind === 'collect' ? 'payments' : 'payouts';
    const res = await callProvider(`${this.base}/${path}/${encodeURIComponent(providerRef)}/verify`, { headers: this.headers() });
    return MonerooProvider.mapStatus(res?.data?.status);
  }

  static mapStatus(s: string | undefined): ProviderStatus {
    if (s === 'success') return 'success';
    if (s === 'failed' || s === 'cancelled') return 'failed';
    return 'pending';
  }

  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): WebhookSignal {
    const given = String(headers['x-moneroo-signature'] ?? '');
    const expected = createHmac('sha256', this.cfg.webhookSecret).update(rawBody).digest('hex');
    if (!safeEqual(given, expected)) throw new Error('Signature Moneroo invalide');
    const body = JSON.parse(rawBody.toString('utf8'));
    const event: string = body?.event ?? '';
    const id = body?.data?.id;
    if (!id || !/^(payment|payout)\./.test(event)) throw new Error('Webhook Moneroo mal formé');
    return { kind: event.startsWith('payment.') ? 'collect' : 'payout', providerRef: String(id) };
  }
}
