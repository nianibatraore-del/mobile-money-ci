import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { OperationsService } from './transfers/operations.service';

async function bootstrap() {
  // rawBody : nécessaire pour vérifier la signature des webhooks.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors();

  // Chaque minute : rembourse les codes de retrait expirés, et relit chez les agrégateurs
  // le statut des opérations restées en attente (au cas où un webhook se serait perdu).
  const ops = app.get(OperationsService);
  setInterval(() => {
    ops.expireWithdrawalCodes().catch((e) => console.error(e));
    ops.reconcilePending().catch((e) => console.error(e));
  }, 60_000);

  await app.listen(Number(process.env.PORT ?? 3000));
}
bootstrap();
