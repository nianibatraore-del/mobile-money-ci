import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { OtpChallenge } from './auth/otp.entity';
import { AgentController } from './cash/agent.controller';
import { FeesService } from './fees/fees.service';
import { HealthController } from './health.controller';
import { LedgerEntry } from './ledger/ledger-entry.entity';
import { LedgerService } from './ledger/ledger.service';
import { PAYMENT_PROVIDERS } from './payments/payment-provider';
import { PaymentRouter } from './payments/payment-router';
import { buildProviders } from './payments/providers.factory';
import { WebhookController } from './payments/webhook.controller';
import { Operation } from './transfers/operation.entity';
import { OperationsController } from './transfers/operations.controller';
import { OperationsService } from './transfers/operations.service';
import { User } from './users/user.entity';
import { UsersService } from './users/users.service';
import { LinkedWallet } from './wallets/linked-wallet.entity';
import { OperatorsController, WalletsController } from './wallets/wallets.controller';

export const ENTITIES = [User, OtpChallenge, LinkedWallet, Operation, LedgerEntry];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get('DATABASE_URL'),
        entities: ENTITIES,
        // Pratique pour démarrer ; à remplacer par des migrations avant la production.
        synchronize: config.get('NODE_ENV') !== 'production',
      }),
    }),
    TypeOrmModule.forFeature(ENTITIES),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow('JWT_SECRET'),
        signOptions: { expiresIn: '30d' },
      }),
    }),
  ],
  controllers: [HealthController, AuthController, WalletsController, OperatorsController, OperationsController, AgentController, WebhookController],
  providers: [
    AuthService,
    AuthGuard,
    UsersService,
    FeesService,
    LedgerService,
    OperationsService,
    PaymentRouter,
    { provide: PAYMENT_PROVIDERS, inject: [ConfigService], useFactory: buildProviders },
  ],
})
export class AppModule {}
