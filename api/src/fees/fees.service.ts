import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface FeeQuote {
  amount: number;
  fee: number;
  total: number;
}

/** Montants en FCFA entiers (le XOF n'a pas de centimes). */
@Injectable()
export class FeesService {
  constructor(private readonly config: ConfigService) {}

  private num(key: string, fallback: number): number {
    const v = this.config.get<string>(key);
    return v === undefined ? fallback : Number(v);
  }

  static compute(amount: number, bps: number, min: number): FeeQuote {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error('Le montant doit être un entier positif en FCFA');
    }
    let fee = Math.max(min, Math.ceil((amount * bps) / 10_000));
    // Les agrégateurs (CinetPay notamment) exigent des multiples de 5 FCFA : on arrondit les frais
    // pour que le total débité le soit.
    fee += (5 - ((amount + fee) % 5)) % 5;
    return { amount, fee, total: amount + fee };
  }

  transfer(amount: number): FeeQuote {
    return FeesService.compute(amount, this.num('TRANSFER_FEE_BPS', 100), this.num('TRANSFER_FEE_MIN', 100));
  }

  withdrawal(amount: number): FeeQuote {
    return FeesService.compute(amount, this.num('WITHDRAWAL_FEE_BPS', 100), this.num('WITHDRAWAL_FEE_MIN', 100));
  }

  /** Part des frais reversée à l'agent qui a servi le client. */
  agentCommission(fee: number): number {
    return Math.floor((fee * this.num('AGENT_COMMISSION_SHARE_BPS', 5000)) / 10_000);
  }

  maxTransaction(): number {
    return this.num('MAX_TRANSACTION', 500_000);
  }
}
