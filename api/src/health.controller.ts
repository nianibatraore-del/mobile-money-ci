import { Controller, Get, Header } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Controller()
export class HealthController {
  constructor(private readonly db: DataSource) {}

  /** Utilisé par l'hébergeur pour savoir si l'API répond. */
  @Get('health')
  async health() {
    await this.db.query('SELECT 1');
    return { ok: true };
  }

  /** Page où les agrégateurs renvoient le client après paiement. */
  @Get('paiement-termine')
  @Header('Content-Type', 'text/html; charset=utf-8')
  done() {
    return `<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width"><title>Paiement</title>
<body style="font-family:sans-serif;text-align:center;padding:48px 24px">
<h1>Merci</h1><p>Votre paiement est en cours de traitement. Vous pouvez revenir dans l'application.</p></body></html>`;
  }
}
