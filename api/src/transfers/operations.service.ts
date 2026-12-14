import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomInt } from 'crypto';
import { DataSource, EntityManager, In, LessThan, Repository } from 'typeorm';
import { FeesService } from '../fees/fees.service';
import { Accounts } from '../ledger/accounts';
import { LedgerService } from '../ledger/ledger.service';
import { Operator, normalizeMsisdn } from '../operators/operator';
import { MovementKind, ProviderError, WebhookSignal } from '../payments/payment-provider';
import { PaymentRouter } from '../payments/payment-router';
import { Role, User } from '../users/user.entity';
import { Operation, OperationStatus as S, OperationType as T } from './operation.entity';

export interface TransferRequest {
  idempotencyKey: string;
  sourceOperator: Operator;
  sourceMsisdn: string;
  destOperator: Operator;
  destMsisdn: string;
  amount: number;
}

export interface WithdrawalRequest {
  idempotencyKey: string;
  sourceOperator: Operator;
  sourceMsisdn: string;
  amount: number;
}

export interface DepositRequest {
  idempotencyKey: string;
  destOperator: Operator;
  destMsisdn: string;
  amount: number;
}

/** Résultat final d'une étape chez l'agrégateur, rattaché à notre référence. */
export interface ProviderEvent {
  reference: string;
  kind: 'collection' | 'payout';
  status: 'success' | 'failed';
  reason?: string;
}

const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

/**
 * Cycle de vie de toutes les opérations d'argent.
 *
 * Envoi :     collecte (client valide chez son opérateur) → envoi vers le bénéficiaire → terminé.
 *             Si l'envoi échoue, le client est remboursé automatiquement.
 * Retrait :   collecte → code actif (15 min) → l'agent saisit le code et remet les espèces.
 *             Code expiré : remboursement automatique.
 * Dépôt :     l'agent encaisse les espèces → son float est débité → envoi vers le portefeuille du client.
 * Float :     l'agent recharge son float depuis son propre portefeuille.
 */
@Injectable()
export class OperationsService {
  private readonly log = new Logger(OperationsService.name);

  constructor(
    @InjectRepository(Operation) private readonly ops: Repository<Operation>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly router: PaymentRouter,
    private readonly ledger: LedgerService,
    private readonly fees: FeesService,
    private readonly config: ConfigService,
    private readonly db: DataSource,
  ) {}

  // ---------------------------------------------------------------- création

  async createTransfer(userId: string, r: TransferRequest): Promise<Operation> {
    const quote = this.fees.transfer(r.amount);
    return this.createAndCollect(userId, r.idempotencyKey, {
      type: T.TRANSFER,
      amount: quote.amount,
      fee: quote.fee,
      sourceOperator: r.sourceOperator,
      sourceMsisdn: normalizeMsisdn(r.sourceMsisdn),
      destOperator: r.destOperator,
      destMsisdn: normalizeMsisdn(r.destMsisdn),
    });
  }

  async createWithdrawal(userId: string, r: WithdrawalRequest): Promise<Operation> {
    const quote = this.fees.withdrawal(r.amount);
    return this.createAndCollect(userId, r.idempotencyKey, {
      type: T.WITHDRAWAL,
      amount: quote.amount,
      fee: quote.fee,
      sourceOperator: r.sourceOperator,
      sourceMsisdn: normalizeMsisdn(r.sourceMsisdn),
    });
  }

  async createFloatTopup(agentId: string, r: WithdrawalRequest): Promise<Operation> {
    await this.requireAgent(agentId);
    return this.createAndCollect(agentId, r.idempotencyKey, {
      type: T.FLOAT_TOPUP,
      amount: r.amount,
      fee: 0,
      agentId,
      sourceOperator: r.sourceOperator,
      sourceMsisdn: normalizeMsisdn(r.sourceMsisdn),
    });
  }

  /** Dépôt : l'agent a reçu les espèces ; on débite son float et on verse au client. */
  async createDeposit(agentId: string, r: DepositRequest): Promise<Operation> {
    await this.requireAgent(agentId);
    this.checkAmount(r.amount);
    const existing = await this.ops.findOne({ where: { idempotencyKey: r.idempotencyKey } });
    if (existing) return existing;

    const op = await this.db.transaction(async (m) => {
      const float = -(await this.ledger.balance(Accounts.agentFloat(agentId), m));
      if (float < r.amount) throw new BadRequestException(`Float insuffisant (${float} FCFA disponibles)`);
      const created = await m.getRepository(Operation).save(
        m.getRepository(Operation).create({
          type: T.DEPOSIT,
          status: S.PAYOUT_PENDING,
          userId: agentId,
          agentId,
          idempotencyKey: r.idempotencyKey,
          amount: r.amount,
          fee: 0,
          destOperator: r.destOperator,
          destMsisdn: normalizeMsisdn(r.destMsisdn),
        }),
      );
      await this.ledger.post(m, created.id, 'Dépôt : float agent débité', [
        { account: Accounts.agentFloat(agentId), amount: r.amount },
        { account: Accounts.inTransit, amount: -r.amount },
      ]);
      return created;
    });
    return this.startPayout(op);
  }

  private async createAndCollect(userId: string, idempotencyKey: string, fields: Partial<Operation>): Promise<Operation> {
    this.checkAmount(fields.amount!);
    const existing = await this.ops.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (existing.userId !== userId) throw new ConflictException('Clé d’idempotence déjà utilisée');
      return existing;
    }
    const op = await this.ops.save(this.ops.create({ ...fields, userId, idempotencyKey, status: S.COLLECT_PENDING }));
    try {
      const res = await this.router.collect({
        reference: `${op.id}:collect`,
        operator: op.sourceOperator!,
        msisdn: op.sourceMsisdn!,
        amount: op.amount + op.fee,
        description: this.describe(op),
      });
      await this.ops.update(
        { id: op.id },
        { collectProvider: res.provider, collectProviderRef: res.providerRef, collectCheckoutUrl: res.checkoutUrl },
      );
      if (res.status !== 'pending') await this.handleEvent({ reference: `${op.id}:collect`, kind: 'collection', status: res.status });
    } catch (e) {
      await this.onProviderError(op.id, S.COLLECT_PENDING, e);
    }
    return this.get(op.id);
  }

  // ------------------------------------------------------ événements agrégateur

  /** Appelé par le webhook de l'agrégateur. Idempotent : un événement rejoué ne fait rien. */
  async handleEvent(e: ProviderEvent): Promise<void> {
    const [id, step] = e.reference.split(':');
    const op = await this.ops.findOne({ where: { id } });
    if (!op) throw new NotFoundException(`Opération inconnue : ${e.reference}`);

    if (e.kind === 'collection' && step === 'collect') return this.onCollected(op, e);
    if (e.kind === 'payout' && step === 'payout') return this.onPaidOut(op, e);
    if (e.kind === 'payout' && step === 'refund') return this.onRefunded(op, e);
    throw new BadRequestException(`Événement incohérent : ${e.kind} / ${step}`);
  }

  private async onCollected(op: Operation, e: ProviderEvent): Promise<void> {
    if (e.status === 'failed') {
      await this.transition(op.id, S.COLLECT_PENDING, S.FAILED, undefined, { failureReason: e.reason ?? 'Collecte refusée' });
      return;
    }
    const total = op.amount + op.fee;
    let next: S;
    let code: string | undefined;
    const extra: Partial<Operation> = {};
    if (op.type === T.WITHDRAWAL) {
      next = S.CODE_ACTIVE;
      code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      extra.withdrawalCodeHash = hashCode(code);
      extra.withdrawalCode = code;
      extra.codeExpiresAt = new Date(Date.now() + Number(this.config.get('WITHDRAWAL_CODE_TTL_MINUTES') ?? 15) * 60_000);
    } else if (op.type === T.FLOAT_TOPUP) {
      next = S.COMPLETED;
    } else {
      next = S.PAYOUT_PENDING;
    }
    const credit = op.type === T.FLOAT_TOPUP ? Accounts.agentFloat(op.agentId!) : Accounts.inTransit;
    const moved = await this.transition(op.id, S.COLLECT_PENDING, next, async (m) => {
      await this.ledger.post(m, op.id, `Collecte ${op.type}`, [
        { account: Accounts.providerClearing, amount: total },
        { account: credit, amount: -op.amount },
        { account: Accounts.feeRevenue, amount: -op.fee },
      ]);
    }, extra);
    if (!moved) return;
    if (code) this.notifyWithdrawalCode(op, code);
    if (next === S.PAYOUT_PENDING) await this.startPayout(await this.get(op.id));
  }

  private async onPaidOut(op: Operation, e: ProviderEvent): Promise<void> {
    if (e.status === 'success') {
      await this.transition(op.id, S.PAYOUT_PENDING, S.COMPLETED, (m) =>
        this.ledger.post(m, op.id, `Envoi ${op.type}`, [
          { account: Accounts.inTransit, amount: op.amount },
          { account: Accounts.providerClearing, amount: -op.amount },
        ]),
      );
      return;
    }
    // Échec de l'envoi : on rend l'argent à celui qui l'a avancé.
    if (op.type === T.DEPOSIT) {
      await this.transition(op.id, S.PAYOUT_PENDING, S.REFUNDED, (m) =>
        this.ledger.post(m, op.id, 'Dépôt annulé : float agent recrédité', [
          { account: Accounts.inTransit, amount: op.amount },
          { account: Accounts.agentFloat(op.agentId!), amount: -op.amount },
        ]), { failureReason: e.reason ?? 'Envoi refusé' });
      return;
    }
    if (await this.transition(op.id, S.PAYOUT_PENDING, S.REFUND_PENDING, undefined, { failureReason: e.reason ?? 'Envoi refusé' })) {
      await this.startRefund(await this.get(op.id));
    }
  }

  private async onRefunded(op: Operation, e: ProviderEvent): Promise<void> {
    if (e.status === 'failed') {
      await this.transition(op.id, S.REFUND_PENDING, S.NEEDS_REVIEW);
      this.log.error(`Remboursement en échec pour ${op.id} : intervention manuelle`);
      return;
    }
    const total = op.amount + op.fee;
    await this.transition(op.id, S.REFUND_PENDING, S.REFUNDED, (m) =>
      this.ledger.post(m, op.id, 'Remboursement client', [
        { account: Accounts.inTransit, amount: op.amount },
        { account: Accounts.feeRevenue, amount: op.fee },
        { account: Accounts.providerClearing, amount: -total },
      ]),
    );
  }

  // ------------------------------------------------------------- retraits

  /** L'agent saisit le code présenté par le client, puis remet les espèces. */
  async redeemWithdrawal(agentId: string, rawCode: string): Promise<Operation> {
    await this.requireAgent(agentId);
    const code = rawCode.replace(/\D/g, '');
    const op = await this.ops.findOne({ where: { withdrawalCodeHash: hashCode(code), status: S.CODE_ACTIVE } });
    if (!op || !op.codeExpiresAt || op.codeExpiresAt < new Date()) {
      throw new NotFoundException('Code inconnu ou expiré');
    }
    const commission = this.fees.agentCommission(op.fee);
    const moved = await this.transition(op.id, S.CODE_ACTIVE, S.COMPLETED, (m) =>
      this.ledger.post(m, op.id, 'Retrait servi par un agent', [
        { account: Accounts.inTransit, amount: op.amount },
        { account: Accounts.agentFloat(agentId), amount: -op.amount },
        { account: Accounts.feeRevenue, amount: commission },
        { account: Accounts.agentCommission(agentId), amount: -commission },
      ]), { agentId, withdrawalCodeHash: null, withdrawalCode: null });
    if (!moved) throw new ConflictException('Ce code vient d’être utilisé');
    return this.get(op.id);
  }

  /** À lancer régulièrement (tâche planifiée) : rembourse les codes de retrait expirés. */
  async expireWithdrawalCodes(now = new Date()): Promise<number> {
    const expired = await this.ops.find({ where: { status: S.CODE_ACTIVE, codeExpiresAt: LessThan(now) } });
    for (const op of expired) {
      if (await this.transition(op.id, S.CODE_ACTIVE, S.REFUND_PENDING, undefined, {
        failureReason: 'Code de retrait expiré',
        withdrawalCodeHash: null,
        withdrawalCode: null,
      })) {
        await this.startRefund(await this.get(op.id));
      }
    }
    return expired.length;
  }

  // ------------------------------------------- webhooks et vérification

  /**
   * Un agrégateur signale un changement. On retrouve l'opération par son identifiant chez lui,
   * puis on relit le statut directement par son API : le contenu du webhook n'est jamais cru tel quel.
   */
  async handleSignal(provider: string, signal: WebhookSignal): Promise<void> {
    const ref = signal.providerRef;
    const where =
      signal.kind === 'collect'
        ? [{ collectProvider: provider, collectProviderRef: ref }]
        : [
            { payoutProvider: provider, payoutProviderRef: ref },
            { refundProvider: provider, refundProviderRef: ref },
          ];
    const op = await this.ops.findOne({ where });
    if (!op) {
      this.log.warn(`Signal ${provider} sans opération connue : ${signal.kind} ${ref}`);
      return;
    }
    const step = signal.kind === 'collect' ? 'collect' : op.refundProviderRef === ref ? 'refund' : 'payout';
    await this.checkStep(op, step);
  }

  /** Relit chez l'agrégateur le statut d'une étape en attente et fait avancer l'opération. */
  private async checkStep(op: Operation, step: 'collect' | 'payout' | 'refund'): Promise<void> {
    const provider = step === 'collect' ? op.collectProvider : step === 'payout' ? op.payoutProvider : op.refundProvider;
    const ref = step === 'collect' ? op.collectProviderRef : step === 'payout' ? op.payoutProviderRef : op.refundProviderRef;
    if (!provider || !ref) return;
    const kind: MovementKind = step === 'collect' ? 'collect' : 'payout';
    const status = await this.router.status(provider, kind, ref);
    if (status === 'pending') return;
    await this.handleEvent({ reference: `${op.id}:${step}`, kind: step === 'collect' ? 'collection' : 'payout', status });
  }

  /**
   * Filet de sécurité si un webhook se perd : à lancer chaque minute.
   * Relit le statut des opérations en attente depuis plus de `olderThanMs`.
   */
  async reconcilePending(olderThanMs = 2 * 60_000, now = new Date()): Promise<number> {
    const stale = await this.ops.find({
      where: { status: In([S.COLLECT_PENDING, S.PAYOUT_PENDING, S.REFUND_PENDING]), updatedAt: LessThan(new Date(now.getTime() - olderThanMs)) },
      take: 200,
    });
    for (const op of stale) {
      const step = op.status === S.COLLECT_PENDING ? 'collect' : op.status === S.PAYOUT_PENDING ? 'payout' : 'refund';
      try {
        await this.checkStep(op, step);
      } catch (e) {
        this.log.warn(`Vérification de ${op.id} impossible : ${(e as Error).message}`);
      }
    }
    return stale.length;
  }

  // --------------------------------------------------------------- lecture

  async get(id: string): Promise<Operation> {
    const op = await this.ops.findOne({ where: { id } });
    if (!op) throw new NotFoundException('Opération introuvable');
    return op;
  }

  history(userId: string): Promise<Operation[]> {
    return this.ops.find({ where: [{ userId }, { agentId: userId }], order: { createdAt: 'DESC' }, take: 100 });
  }

  async agentBalances(agentId: string): Promise<{ float: number; commissions: number }> {
    await this.requireAgent(agentId);
    return {
      float: -(await this.ledger.balance(Accounts.agentFloat(agentId))),
      commissions: -(await this.ledger.balance(Accounts.agentCommission(agentId))),
    };
  }

  /** Environnement de test : l'opération en attente la plus récente. */
  latestPending(): Promise<Operation | null> {
    return this.ops.findOne({
      where: { status: In([S.COLLECT_PENDING, S.PAYOUT_PENDING, S.REFUND_PENDING]) },
      order: { updatedAt: 'DESC' },
    });
  }

  pendingCount(): Promise<number> {
    return this.ops.count({ where: { status: In([S.COLLECT_PENDING, S.PAYOUT_PENDING, S.REFUND_PENDING]) } });
  }

  // ------------------------------------------------------------- interne

  private async startPayout(op: Operation): Promise<Operation> {
    try {
      const res = await this.router.payout({
        reference: `${op.id}:payout`,
        operator: op.destOperator!,
        msisdn: op.destMsisdn!,
        amount: op.amount,
        description: this.describe(op),
      });
      await this.ops.update({ id: op.id }, { payoutProvider: res.provider, payoutProviderRef: res.providerRef });
      if (res.status !== 'pending') await this.handleEvent({ reference: `${op.id}:payout`, kind: 'payout', status: res.status });
    } catch (e) {
      if (e instanceof ProviderError && e.executed === false) {
        // Aucun agrégateur n'a pu envoyer : même traitement qu'un envoi refusé (remboursement).
        await this.handleEvent({ reference: `${op.id}:payout`, kind: 'payout', status: 'failed', reason: e.message });
      } else {
        await this.onProviderError(op.id, S.PAYOUT_PENDING, e);
      }
    }
    return this.get(op.id);
  }

  private async startRefund(op: Operation): Promise<void> {
    try {
      const res = await this.router.payout({
        reference: `${op.id}:refund`,
        operator: op.sourceOperator!,
        msisdn: op.sourceMsisdn!,
        amount: op.amount + op.fee,
        description: `Remboursement ${op.id.slice(0, 8)}`,
      });
      await this.ops.update({ id: op.id }, { refundProvider: res.provider, refundProviderRef: res.providerRef });
      if (res.status !== 'pending') await this.handleEvent({ reference: `${op.id}:refund`, kind: 'payout', status: res.status });
    } catch (e) {
      await this.onProviderError(op.id, S.REFUND_PENDING, e);
    }
  }

  /**
   * Erreur d'agrégateur au lancement d'une étape.
   * Collecte jamais partie : l'opération échoue proprement. Toute autre situation (issue inconnue,
   * remboursement impossible) passe en revue manuelle : on ne relance jamais un paiement à l'aveugle.
   */
  private async onProviderError(id: string, from: S, e: unknown): Promise<void> {
    const msg = e instanceof Error ? e.message : String(e);
    const sure = e instanceof ProviderError && e.executed === false;
    const to = from === S.COLLECT_PENDING && sure ? S.FAILED : S.NEEDS_REVIEW;
    this.log.error(`Opération ${id} (${from}) → ${to} : ${msg}`);
    await this.transition(id, from, to, undefined, { failureReason: msg });
  }

  /**
   * Passe une opération de `from` à `to` et écrit le grand livre dans la même
   * transaction. Retourne false si l'opération n'était plus dans l'état `from`
   * (événement rejoué ou traité en parallèle) : rien n'est écrit.
   */
  private async transition(
    id: string,
    from: S,
    to: S,
    effect?: (m: EntityManager) => Promise<void>,
    extra: Partial<Operation> = {},
  ): Promise<boolean> {
    return this.db.transaction(async (m) => {
      const repo = m.getRepository(Operation);
      const current = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!current || current.status !== from) return false;
      if (effect) await effect(m);
      Object.assign(current, extra, { status: to });
      await repo.save(current);
      return true;
    });
  }

  private checkAmount(amount: number): void {
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('Montant invalide');
    if (amount % 5 !== 0) throw new BadRequestException('Le montant doit être un multiple de 5 FCFA');
    if (amount > this.fees.maxTransaction()) {
      throw new BadRequestException(`Montant maximum par opération : ${this.fees.maxTransaction()} FCFA`);
    }
  }

  private async requireAgent(userId: string): Promise<void> {
    const u = await this.users.findOne({ where: { id: userId } });
    if (u?.role !== Role.AGENT) throw new BadRequestException('Réservé aux agents');
  }

  private describe(op: Operation): string {
    return `${op.type} ${op.id.slice(0, 8)}`;
  }

  /** Le code est aussi envoyé par SMS, pour un client qui n'a plus de batterie ou de données. */
  protected notifyWithdrawalCode(op: Operation, code: string): void {
    // TODO : SMS + notification push.
    if (this.config.get('OTP_DEV_ECHO') === 'true') this.log.log(`Code de retrait ${op.id} : ${code}`);
  }
}
