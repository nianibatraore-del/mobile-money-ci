import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { IsEnum, IsInt, IsString, Length, Max, Min } from 'class-validator';
import { AuthGuard, AuthUser, CurrentUser } from '../auth/auth.guard';
import { FeesService } from '../fees/fees.service';
import { Operator } from '../operators/operator';
import { UsersService } from '../users/users.service';
import { Operation, OperationStatus } from './operation.entity';
import { OperationsService } from './operations.service';

class QuoteDto {
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amount: number;
}

class PinProtectedDto {
  @IsString()
  @Length(8, 80)
  idempotencyKey: string;

  @IsString()
  @Length(4, 4)
  pin: string;

  @IsInt()
  @Min(1)
  amount: number;
}

class TransferDto extends PinProtectedDto {
  @IsEnum(Operator)
  sourceOperator: Operator;

  @IsString()
  sourceMsisdn: string;

  @IsEnum(Operator)
  destOperator: Operator;

  @IsString()
  destMsisdn: string;
}

class WithdrawalDto extends PinProtectedDto {
  @IsEnum(Operator)
  sourceOperator: Operator;

  @IsString()
  sourceMsisdn: string;
}

/** Ce que voit le client : le code de retrait seulement s'il est à lui et encore actif. */
export function toClientView(op: Operation, viewerId: string) {
  const { withdrawalCodeHash, withdrawalCode, ...rest } = op;
  const showCode = op.userId === viewerId && op.status === OperationStatus.CODE_ACTIVE;
  return { ...rest, total: op.amount + op.fee, withdrawalCode: showCode ? withdrawalCode : undefined };
}

@Controller()
@UseGuards(AuthGuard)
export class OperationsController {
  constructor(
    private readonly ops: OperationsService,
    private readonly fees: FeesService,
    private readonly users: UsersService,
  ) {}

  @Post('quotes/transfer')
  quoteTransfer(@Body() dto: QuoteDto) {
    return this.fees.transfer(dto.amount);
  }

  @Post('quotes/withdrawal')
  quoteWithdrawal(@Body() dto: QuoteDto) {
    return this.fees.withdrawal(dto.amount);
  }

  @Post('transfers')
  async transfer(@CurrentUser() user: AuthUser, @Body() dto: TransferDto) {
    await this.users.verifyPin(user.sub, dto.pin);
    return toClientView(await this.ops.createTransfer(user.sub, dto), user.sub);
  }

  @Post('withdrawals')
  async withdraw(@CurrentUser() user: AuthUser, @Body() dto: WithdrawalDto) {
    await this.users.verifyPin(user.sub, dto.pin);
    return toClientView(await this.ops.createWithdrawal(user.sub, dto), user.sub);
  }

  @Get('operations')
  async history(@CurrentUser() user: AuthUser) {
    return (await this.ops.history(user.sub)).map((op) => toClientView(op, user.sub));
  }

  @Get('operations/:id')
  async one(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const op = await this.ops.get(id);
    if (op.userId !== user.sub && op.agentId !== user.sub) throw new ForbiddenException();
    return toClientView(op, user.sub);
  }
}
