import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Grand livre en double écriture. Convention : montant positif = débit,
 * négatif = crédit. Les lignes d'une même écriture (même `journalId`) somment à 0.
 */
@Entity('ledger_entries')
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  journalId: string;

  @Index()
  @Column()
  account: string;

  @Column({ type: 'bigint', transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  amount: number;

  @Column()
  memo: string;

  @CreateDateColumn()
  createdAt: Date;
}
