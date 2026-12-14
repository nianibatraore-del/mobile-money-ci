import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Operator } from '../operators/operator';
import {
  MoneyMovement,
  MovementKind,
  PAYMENT_PROVIDERS,
  PaymentProvider,
  ProviderError,
  ProviderResult,
  ProviderStatus,
} from './payment-provider';

export interface RoutedResult extends ProviderResult {
  provider: string;
}

/**
 * Ordre de préférence des agrégateurs, par type de mouvement et par réseau.
 * Exemple : {"collect":{"wave":["moneroo","cinetpay"]},"payout":{"default":["cinetpay","moneroo"]}}
 * Sans règle, l'ordre de PAYMENT_PROVIDERS s'applique.
 */
type Routes = Partial<Record<MovementKind, Partial<Record<Operator | 'default', string[]>>>>;

const FAILURES_BEFORE_PAUSE = 3;
const PAUSE_MS = 60_000;

/**
 * Routeur multi-agrégateurs.
 * - choisit l'agrégateur selon les règles de routage et ce que chacun sait faire ;
 * - bascule sur le suivant si l'un refuse ou est injoignable, seulement quand on est sûr que rien n'est parti ;
 * - met de côté pendant 1 minute un agrégateur qui échoue 3 fois de suite (disjoncteur).
 */
@Injectable()
export class PaymentRouter {
  private readonly log = new Logger(PaymentRouter.name);
  private readonly byName: Map<string, PaymentProvider>;
  private readonly routes: Routes;
  private readonly health = new Map<string, { failures: number; pausedUntil: number }>();

  constructor(
    @Inject(PAYMENT_PROVIDERS) private readonly providers: PaymentProvider[],
    config: ConfigService,
  ) {
    this.byName = new Map(providers.map((p) => [p.name, p]));
    const raw = config.get<string>('PAYMENT_ROUTES');
    this.routes = raw ? JSON.parse(raw) : {};
  }

  get(name: string): PaymentProvider {
    const p = this.byName.get(name);
    if (!p) throw new Error(`Agrégateur inconnu : ${name}`);
    return p;
  }

  /** Agrégateurs à essayer, dans l'ordre. */
  candidates(kind: MovementKind, operator: Operator, now = Date.now()): PaymentProvider[] {
    const order = this.routes[kind]?.[operator] ?? this.routes[kind]?.default ?? this.providers.map((p) => p.name);
    const able = order.map((n) => this.byName.get(n)).filter((p): p is PaymentProvider => !!p && p.supports(kind, operator));
    const healthy = able.filter((p) => (this.health.get(p.name)?.pausedUntil ?? 0) <= now);
    // Si tous sont en pause, on tente quand même plutôt que de tout bloquer.
    return healthy.length ? healthy : able;
  }

  collect(m: MoneyMovement): Promise<RoutedResult> {
    return this.route('collect', m);
  }

  payout(m: MoneyMovement): Promise<RoutedResult> {
    return this.route('payout', m);
  }

  status(provider: string, kind: MovementKind, providerRef: string): Promise<ProviderStatus> {
    return this.get(provider).status(kind, providerRef);
  }

  private async route(kind: MovementKind, m: MoneyMovement): Promise<RoutedResult> {
    const list = this.candidates(kind, m.operator);
    if (!list.length) throw new ProviderError(`Aucun agrégateur ne gère ${kind} sur ${m.operator}`, false);
    const errors: string[] = [];
    for (const p of list) {
      try {
        const res = kind === 'collect' ? await p.collect(m) : await p.payout(m);
        if (res.status === 'failed') {
          // Refus immédiat : rien n'est parti, on peut essayer ailleurs.
          this.recordFailure(p.name);
          errors.push(`${p.name} : refusé`);
          continue;
        }
        this.recordSuccess(p.name);
        return { ...res, provider: p.name };
      } catch (e) {
        this.recordFailure(p.name);
        if (e instanceof ProviderError && e.executed === false) {
          errors.push(`${p.name} : ${e.message}`);
          this.log.warn(`${p.name} indisponible pour ${kind} ${m.reference}, bascule : ${e.message}`);
          continue;
        }
        // Issue inconnue : on ne bascule pas, pour ne jamais payer deux fois.
        this.log.error(`${p.name} : issue inconnue pour ${m.reference}, pas de bascule`);
        throw new ProviderError(`${p.name} : ${(e as Error).message}`, 'unknown');
      }
    }
    throw new ProviderError(`Tous les agrégateurs ont échoué (${errors.join(' ; ')})`, false);
  }

  private recordFailure(name: string) {
    const h = this.health.get(name) ?? { failures: 0, pausedUntil: 0 };
    h.failures += 1;
    if (h.failures >= FAILURES_BEFORE_PAUSE) {
      h.pausedUntil = Date.now() + PAUSE_MS;
      h.failures = 0;
      this.log.warn(`${name} mis en pause ${PAUSE_MS / 1000} s`);
    }
    this.health.set(name, h);
  }

  private recordSuccess(name: string) {
    this.health.set(name, { failures: 0, pausedUntil: 0 });
  }
}
