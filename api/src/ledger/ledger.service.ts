import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { LedgerEntry } from './ledger-entry.entity';

export interface LedgerLine {
  account: string;
  /** Positif = débit, négatif = crédit. */
  amount: number;
}

@Injectable()
export class LedgerService {
  constructor(@InjectRepository(LedgerEntry) private readonly entries: Repository<LedgerEntry>) {}

  /** Enregistre une écriture équilibrée, dans la transaction fournie. */
  async post(manager: EntityManager, journalId: string, memo: string, lines: LedgerLine[]): Promise<void> {
    const nonZero = lines.filter((l) => l.amount !== 0);
    const sum = nonZero.reduce((s, l) => s + l.amount, 0);
    if (sum !== 0) throw new Error(`Écriture déséquilibrée (${memo}) : ${sum}`);
    if (nonZero.some((l) => !Number.isInteger(l.amount))) throw new Error('Montants entiers uniquement');
    await manager.getRepository(LedgerEntry).save(nonZero.map((l) => ({ journalId, memo, ...l })));
  }

  /** Solde d'un compte (débits − crédits). */
  async balance(account: string, manager?: EntityManager): Promise<number> {
    const repo = manager ? manager.getRepository(LedgerEntry) : this.entries;
    const rows = await repo.find({ where: { account } });
    return rows.reduce((s, r) => s + Number(r.amount), 0);
  }
}
