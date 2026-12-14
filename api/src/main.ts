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

  // Rembourse les codes de retrait expirés chaque minute.
  const ops = app.get(OperationsService);
  setInterval(() => ops.expireWithdrawalCodes().catch((e) => console.error(e)), 60_000);

  await app.listen(Number(process.env.PORT ?? 3000));
}
bootstrap();
