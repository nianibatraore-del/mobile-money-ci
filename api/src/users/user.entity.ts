import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum Role {
  CUSTOMER = 'customer',
  AGENT = 'agent',
}

export enum KycStatus {
  NONE = 'none',
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Numéro national à 10 chiffres. */
  @Column({ unique: true })
  phone: string;

  @Column({ nullable: true })
  fullName?: string;

  @Column({ type: 'varchar', default: Role.CUSTOMER })
  role: Role;

  @Column({ type: 'varchar', default: KycStatus.NONE })
  kycStatus: KycStatus;

  @Column({ nullable: true })
  pinHash?: string;

  @Column({ default: 0 })
  failedPinAttempts: number;

  /** Pour un agent : nom du point de vente. */
  @Column({ nullable: true })
  agentShopName?: string;

  @CreateDateColumn()
  createdAt: Date;
}
