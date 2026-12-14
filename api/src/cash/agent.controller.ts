import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsEnum, IsInt, IsString, Length, Min } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { Operator } from '../operators/operator';
import { OperationsService } from '../transfers/operations.service';
import { toClientView } from '../transfers/operations.controller';
import { UsersService } from '../users/users.service';

class RedeemDto {
  @IsString()
  code: string;

  @IsString()
  @Length(4, 4)
  pin: string;
}

class DepositDto {
  @IsString()
  @Length(8, 80)
  idempotencyKey: string;

  @IsString()
  @Length(4, 4)
  pin: string;

  @IsEnum(Operator)
  destOperator: Operator;

  @IsString()
  destMsisdn: string;

  @IsInt()
  @Min(1)
  amount: number;
}

class TopupDto {
  @IsString()
  @Length(8, 80)
  idempotencyKey: string;

  @IsString()
  @Length(4, 4)
  pin: string;

  @IsEnum(Operator)
  sourceOperator: Operator;

  @IsString()
  sourceMsisdn: string;

  @IsInt()
  @Min(1)
  amount: number;
}

/** Mode agent : retraits, dépôts, float et commissions. */
@Controller('agent')
@UseGuards(AuthGuard)
export class AgentController {
  constructor(
    private readonly ops: OperationsService,
    private readonly users: UsersService,
  ) {}

  @Get('balances')
  balances(@CurrentUser() user: AuthUser) {
    return this.ops.agentBalances(user.sub);
  }

  @Post('withdrawals/redeem')
  async redeem(@CurrentUser() user: AuthUser, @Body() dto: RedeemDto) {
    await this.users.verifyPin(user.sub, dto.pin);
    const op = await this.ops.redeemWithdrawal(user.sub, dto.code);
    return { ...toClientView(op, user.sub), cashToHandOver: op.amount };
  }

  @Post('deposits')
  async deposit(@CurrentUser() user: AuthUser, @Body() dto: DepositDto) {
    await this.users.verifyPin(user.sub, dto.pin);
    return toClientView(await this.ops.createDeposit(user.sub, dto), user.sub);
  }

  @Post('float/topup')
  async topup(@CurrentUser() user: AuthUser, @Body() dto: TopupDto) {
    await this.users.verifyPin(user.sub, dto.pin);
    return toClientView(await this.ops.createFloatTopup(user.sub, dto), user.sub);
  }
}
