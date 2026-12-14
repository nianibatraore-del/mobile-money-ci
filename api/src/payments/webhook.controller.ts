import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { OperationsService } from '../transfers/operations.service';
import { PAYMENT_PROVIDER, PaymentProvider, ProviderEvent } from './payment-provider';

@Controller()
export class WebhookController {
  constructor(
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly ops: OperationsService,
    private readonly config: ConfigService,
  ) {}

  /** Notifications de l'agrégateur (collecte ou envoi terminés). */
  @Post('payments/webhook')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>) {
    let event: ProviderEvent;
    try {
      event = this.provider.parseWebhook(req.headers, req.rawBody ?? Buffer.from(''));
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    await this.ops.handleEvent(event);
    return { ok: true };
  }

  /** Développement uniquement : termine une opération du simulateur sans signature. */
  @Post('sandbox/settle')
  @HttpCode(200)
  async settle(@Body() event: ProviderEvent) {
    if (this.provider.name !== 'sandbox' || this.config.get('NODE_ENV') === 'production') throw new ForbiddenException();
    await this.ops.handleEvent(event);
    return { ok: true };
  }
}
