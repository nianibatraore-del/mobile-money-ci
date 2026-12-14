import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { normalizeMsisdn } from '../operators/operator';
import { OperationsService } from '../transfers/operations.service';
import { UsersService } from '../users/users.service';
import { PaymentRouter } from './payment-router';
import { SandboxProvider } from './sandbox.provider';

@Controller()
export class WebhookController {
  constructor(
    private readonly router: PaymentRouter,
    private readonly ops: OperationsService,
    private readonly config: ConfigService,
    private readonly users: UsersService,
  ) {}

  /**
   * Notifications des agrégateurs : une adresse par agrégateur (…/payments/webhook/cinetpay, …/moneroo).
   * Le webhook dit seulement quelle opération regarder ; son statut est relu par l'API de l'agrégateur.
   */
  @Post('payments/webhook/:provider')
  @HttpCode(200)
  async webhook(@Param('provider') name: string, @Req() req: RawBodyRequest<Request>) {
    let provider;
    try {
      provider = this.router.get(name);
    } catch {
      throw new BadRequestException('Agrégateur inconnu');
    }
    let signal;
    try {
      signal = provider.parseWebhook(req.headers, req.rawBody ?? Buffer.from(''), req.body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    await this.ops.handleSignal(name, signal);
    return { ok: true };
  }

  /**
   * Développement et environnement de test uniquement : fixe le résultat d'un mouvement du simulateur
   * (`reference` = `<id opération>:collect|payout|refund`), puis fait avancer l'opération.
   */
  @Post('sandbox/settle')
  @HttpCode(200)
  async settle(@Body() body: { reference: string; status: 'success' | 'failed'; provider?: string }) {
    if (this.config.get('ALLOW_SANDBOX_SETTLE') !== 'true') throw new ForbiddenException();
    const provider = this.router.get(body.provider ?? 'sandbox');
    if (!(provider instanceof SandboxProvider)) throw new ForbiddenException();
    const providerRef = provider.settle(body.reference, body.status);
    const kind = body.reference.endsWith(':collect') ? 'collect' : 'payout';
    await this.ops.handleSignal(provider.name, { kind, providerRef });
    return { ok: true };
  }

  /**
   * Environnement de test uniquement : fait avancer d'une étape l'opération en attente la plus récente
   * (validation du client, puis envoi au bénéficiaire). `status` : success (par défaut) ou failed.
   */
  @Post('sandbox/advance')
  @HttpCode(200)
  async advance(@Body() body: { status?: 'success' | 'failed' }) {
    if (this.config.get('ALLOW_SANDBOX_SETTLE') !== 'true') throw new ForbiddenException();
    const op = await this.ops.latestPending();
    if (!op) return { ok: false, message: 'Aucune opération en attente' };
    const step = op.status === 'collect_pending' ? 'collect' : op.status === 'payout_pending' ? 'payout' : 'refund';
    const providerName = (step === 'collect' ? op.collectProvider : step === 'payout' ? op.payoutProvider : op.refundProvider) ?? 'sandbox';
    await this.settle({ reference: `${op.id}:${step}`, status: body?.status ?? 'success', provider: providerName });
    const after = await this.ops.get(op.id);
    return { ok: true, operation: op.id, step, status: after.status };
  }

  /** Environnement de test uniquement : transforme un compte existant en agent (il doit se reconnecter). */
  @Post('sandbox/make-agent')
  @HttpCode(200)
  async makeAgent(@Body() body: { phone: string; shopName?: string }) {
    if (this.config.get('ALLOW_SANDBOX_SETTLE') !== 'true') throw new ForbiddenException();
    const user = await this.users.findOrCreateByPhone(normalizeMsisdn(body.phone));
    await this.users.makeAgent(user.id, body.shopName ?? 'Point de test');
    return { ok: true };
  }
}
