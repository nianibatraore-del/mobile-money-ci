import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { Operator } from '../operators/operator';

/** Un portefeuille Orange/MTN/Moov/Wave que l'utilisateur a lié à l'app. */
@Entity('linked_wallets')
@Index(['userId', 'operator', 'msisdn'], { unique: true })
export class LinkedWallet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column({ type: 'varchar' })
  operator: Operator;

  @Column()
  msisdn: string;

  @CreateDateColumn()
  createdAt: Date;
}
