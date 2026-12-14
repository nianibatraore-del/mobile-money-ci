import { Operator } from '../operators/operator';

export type ProviderStatus = 'pending' | 'success' | 'failed';

export interface MoneyMovement {
  /** Notre référence unique : sert de clé d'idempotence chez l'agrégateur. */
  reference: string;
  operator: Operator;
  msisdn: string;
  amount: number;
  description: string;
}

export interface ProviderResult {
  providerRef: string;
  status: ProviderStatus;
}

export interface ProviderEvent {
  reference: string;
  kind: 'collection' | 'payout';
  status: Exclude<ProviderStatus, 'pending'>;
  reason?: string;
}

/**
 * Interface commune à tous les agrégateurs (CinetPay, Hub2, PayDunya…).
 * Le reste de l'API n'en connaît pas d'autre : changer d'agrégateur,
 * ou passer aux connexions directes / PI-SPI, ne touche que l'adaptateur.
 */
export interface PaymentProvider {
  readonly name: string;
  /** Demande de paiement envoyée au téléphone du payeur, qui valide chez son opérateur. */
  collect(m: MoneyMovement): Promise<ProviderResult>;
  /** Envoi vers un portefeuille. */
  payout(m: MoneyMovement): Promise<ProviderResult>;
  /** Vérifie la signature d'un webhook et le traduit. Lève une erreur si la signature est fausse. */
  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): ProviderEvent;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
