import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsEnum, IsString } from 'class-validator';
import { Repository } from 'typeorm';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { Operator, detectNetwork, normalizeMsisdn } from '../operators/operator';
import { LinkedWallet } from './linked-wallet.entity';

class LinkWalletDto {
  @IsEnum(Operator)
  operator: Operator;

  @IsString()
  msisdn: string;
}

@Controller('wallets')
@UseGuards(AuthGuard)
export class WalletsController {
  constructor(@InjectRepository(LinkedWallet) private readonly wallets: Repository<LinkedWallet>) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.wallets.find({ where: { userId: user.sub }, order: { createdAt: 'ASC' } });
  }

  /**
   * La propriété du portefeuille est prouvée à la première collecte :
   * c'est le titulaire qui valide la demande sur son téléphone.
   */
  @Post()
  async link(@CurrentUser() user: AuthUser, @Body() dto: LinkWalletDto) {
    const msisdn = normalizeMsisdn(dto.msisdn);
    const existing = await this.wallets.findOne({ where: { userId: user.sub, operator: dto.operator, msisdn } });
    return existing ?? this.wallets.save(this.wallets.create({ userId: user.sub, operator: dto.operator, msisdn }));
  }
}

@Controller('operators')
export class OperatorsController {
  @Post('detect')
  detect(@Body() body: { msisdn: string }) {
    return { msisdn: normalizeMsisdn(body.msisdn), network: detectNetwork(body.msisdn) };
  }
}
