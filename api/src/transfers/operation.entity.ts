import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Operator } from '../operators/operator';

export enum OperationType {
  /** Envoi d'un portefeuille vers un autre, tous réseaux. */
  TRANSFER = 'transfer',
  /** Retrait d'espèces chez un agent, avec code à usage unique. */
  WITHDRAWAL = 'withdrawal',
  /** Dépôt d'espèces chez un agent, versé sur le portefeuille du client. */
  DEPOSIT = 'deposit',
  /** Rechargement du float d'un agent depuis son propre portefeuille. */
  FLOAT_TOPUP = 'float_topup',
}

export enum OperationStatus {
  COLLECT_PENDING = 'collect_pending',
  /** Retrait : fonds collectés, code actif, en attente de l'agent. */
  CODE_ACTIVE = 'code_active',
  PAYOUT_PENDING = 'payout_pending',
  COMPLETED = 'completed',
  /** La collecte a échoué : rien n'a été débité. */
  FAILED = 'failed',
  REFUND_PENDING = 'refund_pending',
  REFUNDED = 'refunded',
  /** Remboursement en échec : intervention manuelle requise. */
  NEEDS_REVIEW = 'needs_review',
}

@Entity('operations')
export class Operation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  type: OperationType;

  @Column({ type: 'varchar' })
  status: OperationStatus;

  /** Client (ou agent pour un rechargement de float). */
  @Index()
  @Column()
  userId: string;

  /** Clé envoyée par l'app : un même envoi ne part jamais deux fois. */
  @Column({ unique: true })
  idempotencyKey: string;

  @Column({ type: 'int' })
  amount: number;

  @Column({ type: 'int' })
  fee: number;

  @Column({ type: 'varchar', nullable: true })
  sourceOperator?: Operator;

  @Column({ nullable: true })
  sourceMsisdn?: string;

  @Column({ type: 'varchar', nullable: true })
  destOperator?: Operator;

  @Column({ nullable: true })
  destMsisdn?: string;

  @Index()
  @Column({ nullable: true })
  agentId?: string;

  /** Empreinte du code de retrait : sert à le retrouver quand l'agent le saisit. */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  withdrawalCodeHash?: string | null;

  /**
   * Code en clair, montré au client dans l'app tant qu'il est actif,
   * effacé dès qu'il est utilisé ou expiré. Jamais renvoyé à un agent.
   */
  @Column({ type: 'varchar', nullable: true })
  withdrawalCode?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  codeExpiresAt?: Date;

  /** Agrégateur choisi par le routeur pour chaque étape, et identifiant de l'opération chez lui. */
  @Column({ nullable: true })
  collectProvider?: string;

  @Index()
  @Column({ nullable: true })
  collectProviderRef?: string;

  /** Page de paiement de l'agrégateur, quand la collecte se valide chez lui. */
  @Column({ nullable: true })
  collectCheckoutUrl?: string;

  @Column({ nullable: true })
  payoutProvider?: string;

  @Index()
  @Column({ nullable: true })
  payoutProviderRef?: string;

  @Column({ nullable: true })
  refundProvider?: string;

  @Index()
  @Column({ nullable: true })
  refundProviderRef?: string;

  @Column({ nullable: true })
  failureReason?: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
