import { ConfigService } from '@nestjs/config';
import { CinetPayProvider } from './cinetpay.provider';
import { MonerooProvider } from './moneroo.provider';
import { PaymentProvider } from './payment-provider';
import { SandboxProvider } from './sandbox.provider';

/**
 * Construit les agrégateurs listés dans PAYMENT_PROVIDERS (ex. « cinetpay,moneroo »), dans l'ordre de préférence.
 * Hub2 et PayDunya s'ajouteront ici dès que leur documentation marchand sera disponible.
 */
export function buildProviders(config: ConfigService): PaymentProvider[] {
  const names = config
    .get<string>('PAYMENT_PROVIDERS', 'sandbox')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const publicUrl = config.get<string>('PUBLIC_API_URL', 'http://localhost:3000');
  const returnUrl = config.get<string>('PAYMENT_RETURN_URL', `${publicUrl}/paiement-termine`);
  return names.map((name) => {
    switch (name) {
      case 'sandbox':
        return new SandboxProvider(config.getOrThrow('SANDBOX_WEBHOOK_SECRET'));
      case 'cinetpay':
        return new CinetPayProvider({
          apiKey: config.getOrThrow('CINETPAY_API_KEY'),
          siteId: config.getOrThrow('CINETPAY_SITE_ID'),
          secretKey: config.getOrThrow('CINETPAY_SECRET_KEY'),
          transferPassword: config.getOrThrow('CINETPAY_TRANSFER_PASSWORD'),
          notifyUrl: `${publicUrl}/payments/webhook/cinetpay`,
          returnUrl,
        });
      case 'moneroo':
        return new MonerooProvider({
          secretKey: config.getOrThrow('MONEROO_SECRET_KEY'),
          webhookSecret: config.getOrThrow('MONEROO_WEBHOOK_SECRET'),
          returnUrl,
          customerEmailDomain: config.get('MONEROO_CUSTOMER_EMAIL_DOMAIN', 'clients.example.ci'),
        });
      default:
        throw new Error(`Agrégateur « ${name} » non pris en charge`);
    }
  });
}
