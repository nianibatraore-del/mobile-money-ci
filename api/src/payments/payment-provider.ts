import { Operator } from '../operators/operator';

export type ProviderStatus = 'pending' | 'success' | 'failed';
export type MovementKind = 'collect' | 'payout';

export interface MoneyMovement {
  /** Notre référence unique (`<opération>:collect|payout|refund`). */
  reference: string;
  operator: Operator;
  /** Numéro national à 10 chiffres. */
  msisdn: string;
  amount: number;
  description: string;
}

export interface ProviderResult {
  /** Identifiant chez l'agrégateur : sert à retrouver l'opération et à vérifier son statut. */
  providerRef: string;
  status: ProviderStatus;
  /**
   * Certains agrégateurs (CinetPay, Moneroo) font valider la collecte sur leur page de paiement.
   * L'app l'ouvre alors pour le client.
   */
  checkoutUrl?: string;
}

/** Ce qu'un webhook nous apprend : quelle opération regarder. Le statut, lui, est toujours revérifié par l'API. */
export interface WebhookSignal {
  kind: MovementKind;
  providerRef: string;
}

/**
 * Erreur d'un agrégateur.
 * `executed: false` = on est sûr que rien n'est parti (refus, validation, connexion impossible) :
 * le routeur peut essayer un autre agrégateur.
 * `executed: 'unknown'` = délai dépassé ou réponse illisible après envoi : l'opération a peut-être été
 * exécutée. Le routeur ne bascule JAMAIS dans ce cas (risque de double envoi) ; la vérification
 * périodique des statuts tranchera.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly executed: false | 'unknown',
  ) {
    super(message);
  }
}

/**
 * Interface commune à tous les agrégateurs (CinetPay, Moneroo, Hub2, PayDunya…).
 * Le reste de l'API ne connaît que le routeur, qui choisit l'agrégateur.
 */
export interface PaymentProvider {
  readonly name: string;
  /** L'agrégateur sait-il faire ce mouvement sur ce réseau ? */
  supports(kind: MovementKind, operator: Operator): boolean;
  /** Demande de paiement au payeur, qui valide chez son opérateur (ou sur la page de l'agrégateur). */
  collect(m: MoneyMovement): Promise<ProviderResult>;
  /** Envoi vers un portefeuille. */
  payout(m: MoneyMovement): Promise<ProviderResult>;
  /** Statut actuel, lu directement chez l'agrégateur. */
  status(kind: MovementKind, providerRef: string): Promise<ProviderStatus>;
  /** Vérifie l'authenticité d'un webhook quand l'agrégateur le permet, et dit quelle opération il concerne. */
  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer, body: unknown): WebhookSignal;
}

export const PAYMENT_PROVIDERS = Symbol('PAYMENT_PROVIDERS');
