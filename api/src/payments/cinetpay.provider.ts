import { createHmac, randomUUID } from 'crypto';
import { Operator } from '../operators/operator';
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

export interface CinetPayConfig {
  apiKey: string;
  siteId: string;
  /** Clé secrète du compte marchand : signe les notifications de paiement (en-tête x-token). */
  secretKey: string;
  /** Mot de passe de l'API de transfert. */
  transferPassword: string;
  /** URL publique de notre webhook (…/payments/webhook/cinetpay). */
  notifyUrl: string;
  returnUrl: string;
  checkoutBaseUrl?: string;
  transferBaseUrl?: string;
}

/** Ordre des champs signés dans le x-token (documentation CinetPay « HMAC »). */
const HMAC_FIELDS = [
  'cpm_site_id',
  'cpm_trans_id',
  'cpm_trans_date',
  'cpm_amount',
  'cpm_currency',
  'signature',
  'payment_method',
  'cel_phone_num',
  'cpm_phone_prefixe',
  'cpm_language',
  'cpm_version',
  'cpm_payment_config',
  'cpm_page_action',
  'cpm_custom',
  'cpm_designation',
  'cpm_error_message',
];

/**
 * Adaptateur CinetPay (https://docs.cinetpay.com).
 * Collecte : guichet CinetPay (`payment_url`), mobile money uniquement, numéro du client imposé.
 * Envoi : API de transfert (connexion, ajout du contact, envoi). Par défaut CinetPay demande une
 * confirmation par e-mail de chaque transfert, sauf si notre IP serveur est autorisée par leur support.
 * Les montants doivent être des multiples de 5 FCFA.
 */
export class CinetPayProvider implements PaymentProvider {
  readonly name = 'cinetpay';
  private readonly checkout: string;
  private readonly transfer: string;
  private token?: { value: string; at: number };

  constructor(private readonly cfg: CinetPayConfig) {
    this.checkout = cfg.checkoutBaseUrl ?? 'https://api-checkout.cinetpay.com/v2';
    this.transfer = cfg.transferBaseUrl ?? 'https://client.cinetpay.com/v1';
  }

  supports(): boolean {
    return true;
  }

  private static checkAmount(amount: number) {
    if (amount % 5 !== 0) throw new ProviderError(`CinetPay exige un multiple de 5 FCFA (${amount})`, false);
  }

  /** Identifiant de transaction côté CinetPay : alphanumérique, choisi par nous. */
  private static newId(prefix: string) {
    return `${prefix}${randomUUID().replace(/-/g, '')}`.slice(0, 32);
  }

  // ------------------------------------------------------------- collecte

  async collect(m: MoneyMovement): Promise<ProviderResult> {
    CinetPayProvider.checkAmount(m.amount);
    const transactionId = CinetPayProvider.newId('C');
    const res = await callProvider(`${this.checkout}/payment`, {
      json: {
        apikey: this.cfg.apiKey,
        site_id: this.cfg.siteId,
        transaction_id: transactionId,
        amount: m.amount,
        currency: 'XOF',
        description: m.description.replace(/[#/$_&]/g, ' '),
        notify_url: this.cfg.notifyUrl,
        return_url: this.cfg.returnUrl,
        channels: 'MOBILE_MONEY',
        customer_phone_number: m.msisdn,
        lock_phone_number: true,
        metadata: m.reference,
        lang: 'fr',
      },
    });
    if (String(res?.code) !== '201' || !res?.data?.payment_url) {
      throw new ProviderError(`CinetPay a refusé : ${res?.message ?? 'réponse inattendue'}`, false);
    }
    return { providerRef: transactionId, status: 'pending', checkoutUrl: res.data.payment_url };
  }

  private async collectStatus(transactionId: string): Promise<ProviderStatus> {
    const res = await callProvider(`${this.checkout}/payment/check`, {
      json: { apikey: this.cfg.apiKey, site_id: this.cfg.siteId, transaction_id: transactionId },
    });
    const s = res?.data?.status;
    if (s === 'ACCEPTED') return 'success';
    if (s === 'REFUSED') return 'failed';
    return 'pending';
  }

  // ---------------------------------------------------------------- envoi

  private async login(force = false): Promise<string> {
    if (!force && this.token && Date.now() - this.token.at < 4 * 60_000) return this.token.value;
    const res = await callProvider(`${this.transfer}/auth/login?lang=fr`, {
      form: { apikey: this.cfg.apiKey, password: this.cfg.transferPassword },
    });
    if (res?.code !== 0 || !res?.data?.token) throw new ProviderError(`connexion CinetPay refusée (${res?.code})`, false);
    this.token = { value: res.data.token, at: Date.now() };
    return this.token.value;
  }

  private async transferCall(path: string, form?: Record<string, string>, query: Record<string, string> = {}) {
    for (const force of [false, true]) {
      const token = await this.login(force);
      const qs = new URLSearchParams({ token, lang: 'fr', ...query }).toString();
      const res = await callProvider(`${this.transfer}${path}?${qs}`, form ? { form } : {});
      if (res?.code === 706 && !force) continue; // jeton expiré : on se reconnecte une fois
      return res;
    }
  }

  async payout(m: MoneyMovement): Promise<ProviderResult> {
    CinetPayProvider.checkAmount(m.amount);
    // 1. Le numéro doit être dans les contacts (sans effet s'il y est déjà).
    await this.transferCall('/transfer/contact', {
      data: JSON.stringify([{ prefix: '225', phone: m.msisdn, name: 'Client', surname: m.msisdn, email: '' }]),
    });
    // 2. Envoi.
    const clientTransactionId = CinetPayProvider.newId('P');
    const res = await this.transferCall('/transfer/money/send/contact', {
      data: JSON.stringify([
        {
          prefix: '225',
          phone: m.msisdn,
          amount: m.amount,
          notify_url: this.cfg.notifyUrl,
          client_transaction_id: clientTransactionId,
          ...(m.operator === Operator.WAVE ? { payment_method: 'WAVECI' } : {}),
        },
      ]),
    });
    if (res?.code === 602) throw new ProviderError('solde CinetPay insuffisant', false);
    if (res?.code !== 0) throw new ProviderError(`envoi CinetPay refusé (${res?.code} ${res?.message ?? ''})`, false);
    return { providerRef: clientTransactionId, status: 'pending' };
  }

  private async payoutStatus(clientTransactionId: string): Promise<ProviderStatus> {
    const res = await this.transferCall('/transfer/check/money', undefined, { client_transaction_id: clientTransactionId });
    const item = Array.isArray(res?.data) ? res.data[0] : res?.data;
    // À confirmer en bac à sable avec CinetPay : seul « VAL » (validé) est documenté.
    if (item?.treatment_status === 'VAL') return 'success';
    if (['REJ', 'REJECTED', 'FAIL'].includes(item?.treatment_status)) return 'failed';
    return 'pending';
  }

  status(kind: MovementKind, providerRef: string): Promise<ProviderStatus> {
    return kind === 'collect' ? this.collectStatus(providerRef) : this.payoutStatus(providerRef);
  }

  // -------------------------------------------------------------- webhook

  /**
   * Notification de paiement : formulaire signé (x-token). Notification de transfert : format non
   * documenté et non signé, on n'en tire que l'identifiant. Dans les deux cas le statut est relu par l'API.
   */
  parseWebhook(headers: Record<string, string | string[] | undefined>, _raw: Buffer, body: unknown): WebhookSignal {
    const b = (body ?? {}) as Record<string, string>;
    if (b.cpm_trans_id) {
      const data = HMAC_FIELDS.map((f) => b[f] ?? '').join('');
      const expected = createHmac('sha256', this.cfg.secretKey).update(data).digest('hex');
      if (!safeEqual(String(headers['x-token'] ?? ''), expected)) throw new Error('x-token CinetPay invalide');
      return { kind: 'collect', providerRef: b.cpm_trans_id };
    }
    const ref = b.client_transaction_id;
    if (!ref) throw new Error('Notification CinetPay sans identifiant');
    return { kind: 'payout', providerRef: ref };
  }
}
