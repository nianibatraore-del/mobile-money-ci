import { createHmac } from 'crypto';
import { Operator } from '../operators/operator';
import { CinetPayProvider } from './cinetpay.provider';
import { MonerooProvider } from './moneroo.provider';
import { ProviderError } from './payment-provider';

type Call = { url: string; init: RequestInit };

function mockFetch(responses: Array<{ status?: number; body: unknown } | Error>) {
  const calls: Call[] = [];
  const queue = [...responses];
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error('appel inattendu');
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  }) as typeof fetch;
  return calls;
}

const m = { reference: 'abc:collect', operator: Operator.ORANGE, msisdn: '0758123456', amount: 10_100, description: 'transfer abc' };

describe('MonerooProvider', () => {
  const p = new MonerooProvider({ secretKey: 'sk', webhookSecret: 'wh', returnUrl: 'https://x/ok', customerEmailDomain: 'c.ci' });

  it('initialise une collecte avec la bonne méthode et renvoie la page de paiement', async () => {
    const calls = mockFetch([{ body: { data: { id: 'pay_1', checkout_url: 'https://checkout.moneroo.io/pay_1' } } }]);
    const res = await p.collect(m);
    expect(res).toEqual({ providerRef: 'pay_1', status: 'pending', checkoutUrl: 'https://checkout.moneroo.io/pay_1' });
    expect(calls[0].url).toBe('https://api.moneroo.io/v1/payments/initialize');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ amount: 10_100, currency: 'XOF', methods: ['orange_ci'] });
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer sk');
  });

  it('envoie vers Wave au format international', async () => {
    const calls = mockFetch([{ body: { data: { id: 'po_1' } } }]);
    await p.payout({ ...m, operator: Operator.WAVE });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ method: 'wave_ci', recipient: { msisdn: '2250758123456' } });
  });

  it('lit le statut', async () => {
    mockFetch([{ body: { data: { status: 'success' } } }, { body: { data: { status: 'cancelled' } } }]);
    expect(await p.status('collect', 'pay_1')).toBe('success');
    expect(await p.status('payout', 'po_1')).toBe('failed');
  });

  it('erreur 4xx : rien n’est parti, 5xx : issue inconnue', async () => {
    mockFetch([{ status: 422, body: { message: 'invalid' } }]);
    await expect(p.payout(m)).rejects.toMatchObject({ executed: false });
    mockFetch([{ status: 502, body: {} }]);
    await expect(p.payout(m)).rejects.toMatchObject({ executed: 'unknown' });
  });

  it('vérifie la signature du webhook', () => {
    const raw = Buffer.from(JSON.stringify({ event: 'payout.success', data: { id: 'po_1', status: 'success' } }));
    const sig = createHmac('sha256', 'wh').update(raw).digest('hex');
    expect(p.parseWebhook({ 'x-moneroo-signature': sig }, raw)).toEqual({ kind: 'payout', providerRef: 'po_1' });
    expect(() => p.parseWebhook({ 'x-moneroo-signature': 'faux' }, raw)).toThrow();
  });
});

describe('CinetPayProvider', () => {
  const p = new CinetPayProvider({
    apiKey: 'key',
    siteId: '123',
    secretKey: 'secret',
    transferPassword: 'pw',
    notifyUrl: 'https://api/payments/webhook/cinetpay',
    returnUrl: 'https://x/ok',
  });

  it('refuse les montants qui ne sont pas des multiples de 5, sans appel', async () => {
    const calls = mockFetch([]);
    await expect(p.collect({ ...m, amount: 10_101 })).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });

  it('initialise une collecte mobile money avec le numéro du client imposé', async () => {
    const calls = mockFetch([{ body: { code: '201', data: { payment_url: 'https://checkout.cinetpay.com/x', payment_token: 't' } } }]);
    const res = await p.collect(m);
    expect(res.checkoutUrl).toBe('https://checkout.cinetpay.com/x');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ apikey: 'key', site_id: '123', channels: 'MOBILE_MONEY', customer_phone_number: '0758123456', lock_phone_number: true });
    expect(body.transaction_id).toBe(res.providerRef);
  });

  it('envoie vers Wave : connexion, contact, transfert avec WAVECI', async () => {
    const calls = mockFetch([
      { body: { code: 0, data: { token: 'tok' } } },
      { body: { code: 0, data: [] } },
      { body: { code: 0, data: [[{ transaction_id: 'T1', treatment_status: 'NEW' }]] } },
    ]);
    const res = await p.payout({ ...m, amount: 10_000, operator: Operator.WAVE });
    expect(calls[0].url).toContain('/auth/login');
    expect(calls[2].url).toContain('/transfer/money/send/contact?token=tok');
    const sent = JSON.parse(new URLSearchParams(String(calls[2].init.body)).get('data')!);
    expect(sent[0]).toMatchObject({ prefix: '225', phone: '0758123456', amount: 10_000, payment_method: 'WAVECI', client_transaction_id: res.providerRef });
  });

  it('solde CinetPay insuffisant : rien n’est parti (le routeur peut basculer)', async () => {
    mockFetch([{ body: { code: 0, data: [] } }, { body: { code: 602, message: 'INSUFFICIENT_BALANCE' } }]);
    await expect(p.payout({ ...m, amount: 10_000 })).rejects.toMatchObject({ executed: false });
  });

  it('vérifie le x-token des notifications de paiement', () => {
    const body: Record<string, string> = { cpm_site_id: '123', cpm_trans_id: 'C1', cpm_amount: '10100', cpm_currency: 'XOF' };
    const order = ['cpm_site_id', 'cpm_trans_id', 'cpm_trans_date', 'cpm_amount', 'cpm_currency', 'signature', 'payment_method', 'cel_phone_num', 'cpm_phone_prefixe', 'cpm_language', 'cpm_version', 'cpm_payment_config', 'cpm_page_action', 'cpm_custom', 'cpm_designation', 'cpm_error_message'];
    const token = createHmac('sha256', 'secret').update(order.map((f) => body[f] ?? '').join('')).digest('hex');
    expect(p.parseWebhook({ 'x-token': token }, Buffer.from(''), body)).toEqual({ kind: 'collect', providerRef: 'C1' });
    expect(() => p.parseWebhook({ 'x-token': 'faux' }, Buffer.from(''), body)).toThrow();
  });

  it('lit le statut d’une collecte', async () => {
    mockFetch([{ body: { code: '00', data: { status: 'ACCEPTED' } } }]);
    expect(await p.status('collect', 'C1')).toBe('success');
  });
});
