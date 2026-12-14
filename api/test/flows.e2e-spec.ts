import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { DataType, newDb } from 'pg-mem';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { AppModule, ENTITIES } from '../src/app.module';
import { Accounts } from '../src/ledger/accounts';
import { LedgerEntry } from '../src/ledger/ledger-entry.entity';
import { LedgerService } from '../src/ledger/ledger.service';
import { PAYMENT_PROVIDERS } from '../src/payments/payment-provider';
import { SandboxProvider, signBody } from '../src/payments/sandbox.provider';
import { OperationsService } from '../src/transfers/operations.service';
import { Role, User } from '../src/users/user.entity';

const SECRET = 'test-secret';

async function memoryDataSource(): Promise<DataSource> {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.registerFunction({ name: 'current_database', implementation: () => 'test' });
  db.public.registerFunction({ name: 'version', implementation: () => 'PostgreSQL 16' });
  db.public.registerFunction({
    name: 'uuid_generate_v4',
    returns: DataType.uuid,
    implementation: () => crypto.randomUUID(),
    impure: true,
  });
  db.registerExtension('uuid-ossp', () => undefined);
  const ds: DataSource = db.adapters.createTypeormDataSource({ type: 'postgres', entities: ENTITIES });
  await ds.initialize();
  await ds.synchronize();
  return ds;
}

describe('Parcours complets (API + grand livre)', () => {
  let app: INestApplication;
  let provider: SandboxProvider;
  let backup: SandboxProvider;
  let ops: OperationsService;
  let ledger: LedgerService;
  let users: Repository<User>;
  let entries: Repository<LedgerEntry>;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'jwt-test';
    process.env.SANDBOX_WEBHOOK_SECRET = SECRET;
    process.env.ALLOW_SANDBOX_SETTLE = 'true';
    process.env.OTP_DEV_ECHO = 'true';
    process.env.DATABASE_URL = 'postgres://unused';
    const ds = await memoryDataSource();
    provider = new SandboxProvider(SECRET, 'sandbox');
    backup = new SandboxProvider(SECRET, 'secours');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken())
      .useValue(ds)
      .overrideProvider(PAYMENT_PROVIDERS)
      .useValue([provider, backup])
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    ops = app.get(OperationsService);
    ledger = app.get(LedgerService);
    users = app.get(getRepositoryToken(User));
    entries = app.get(getRepositoryToken(LedgerEntry));
  });

  afterAll(() => app?.close());

  const http = () => request(app.getHttpServer());

  async function login(phone: string): Promise<{ token: string; userId: string }> {
    const otp = await http().post('/auth/otp/request').send({ phone }).expect(201);
    const res = await http().post('/auth/otp/verify').send({ challengeId: otp.body.challengeId, code: otp.body.devCode }).expect(201);
    await http().post('/auth/pin').set('Authorization', `Bearer ${res.body.token}`).send({ pin: '1234' }).expect(201);
    return res.body;
  }

  /**
   * L'agrégateur termine un mouvement (`<id>:collect|payout|refund`) puis envoie un webhook signé,
   * comme le ferait un vrai agrégateur. L'API relit ensuite le statut chez lui.
   */
  function webhook(body: { reference: string; status: 'success' | 'failed'; kind?: string; reason?: string }, p = provider) {
    const providerRef = p.settle(body.reference, body.status);
    const raw = JSON.stringify({ kind: body.reference.endsWith(':collect') ? 'collect' : 'payout', providerRef });
    return http()
      .post(`/payments/webhook/${p.name}`)
      .set('Content-Type', 'application/json')
      .set('x-signature', signBody(SECRET, raw))
      .send(raw);
  }

  async function expectLedgerBalanced() {
    const all = await entries.find();
    expect(all.reduce((s, e) => s + Number(e.amount), 0)).toBe(0);
  }

  let key = 0;
  const idem = () => `test-key-${++key}-${Date.now()}`;

  it('envoi Orange → Wave : collecte, envoi, terminé', async () => {
    const awa = await login('0758123456');
    const auth = { Authorization: `Bearer ${awa.token}` };
    const created = await http()
      .post('/transfers')
      .set(auth)
      .send({
        idempotencyKey: idem(),
        pin: '1234',
        sourceOperator: 'orange',
        sourceMsisdn: '0758123456',
        destOperator: 'wave',
        destMsisdn: '0501020304',
        amount: 10_000,
      })
      .expect(201);
    expect(created.body).toMatchObject({ status: 'collect_pending', amount: 10_000, fee: 100, total: 10_100 });
    expect(provider.calls.at(-1)).toMatchObject({ kind: 'collect', movement: { amount: 10_100, operator: 'orange' } });

    await webhook({ reference: `${created.body.id}:collect`, status: 'success' }).expect(200);
    expect((await ops.get(created.body.id)).status).toBe('payout_pending');
    expect(provider.calls.at(-1)).toMatchObject({ kind: 'payout', movement: { amount: 10_000, operator: 'wave', msisdn: '0501020304' } });

    await webhook({ reference: `${created.body.id}:payout`, status: 'success' }).expect(200);
    expect((await ops.get(created.body.id)).status).toBe('completed');
    expect(await ledger.balance(Accounts.inTransit)).toBe(0);
    expect(await ledger.balance(Accounts.feeRevenue)).toBe(-100);
    await expectLedgerBalanced();
  });

  it('rejouer un webhook ne fait rien', async () => {
    const before = await entries.count();
    const done = (await ops.history((await users.findOneByOrFail({ phone: '0758123456' })).id))[0];
    await webhook({ reference: `${done.id}:payout`, status: 'success' }).expect(200);
    expect(await entries.count()).toBe(before);
  });

  it('refuse un webhook mal signé', async () => {
    await http()
      .post('/payments/webhook/sandbox')
      .set('Content-Type', 'application/json')
      .set('x-signature', 'faux')
      .send(JSON.stringify({ kind: 'collect', providerRef: 'x' }))
      .expect(400);
  });

  it('un webhook ne peut pas imposer un statut : seul l’agrégateur fait foi', async () => {
    const u = await login('0758000010');
    const t = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000010', destOperator: 'mtn', destMsisdn: '0500000010', amount: 1_000 })
      .expect(201);
    const raw = JSON.stringify({ kind: 'collect', providerRef: provider.refOf(`${t.body.id}:collect`) });
    await http().post('/payments/webhook/sandbox').set('Content-Type', 'application/json').set('x-signature', signBody(SECRET, raw)).send(raw).expect(200);
    // Le simulateur dit toujours « en attente » : rien ne bouge.
    expect((await ops.get(t.body.id)).status).toBe('collect_pending');
  });

  it('agrégateur injoignable : bascule sur le suivant', async () => {
    const u = await login('0758000011');
    provider.failNext = 'unreachable';
    const t = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000011', destOperator: 'moov', destMsisdn: '0100000011', amount: 2_000 })
      .expect(201);
    expect(t.body).toMatchObject({ status: 'collect_pending', collectProvider: 'secours' });
    await webhook({ reference: `${t.body.id}:collect`, status: 'success' }, backup).expect(200);
    const after = await ops.get(t.body.id);
    expect(after.payoutProvider).toBe('sandbox'); // l'envoi repart chez le préféré, qui répond de nouveau
    await webhook({ reference: `${t.body.id}:payout`, status: 'success' }).expect(200);
    expect((await ops.get(t.body.id)).status).toBe('completed');
    await expectLedgerBalanced();
  });

  it('issue inconnue lors d’un envoi : pas de bascule, revue manuelle', async () => {
    const u = await login('0758000012');
    const t = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000012', destOperator: 'wave', destMsisdn: '0700000012', amount: 2_000 })
      .expect(201);
    const backupCalls = backup.calls.length;
    provider.failNext = 'timeout';
    await webhook({ reference: `${t.body.id}:collect`, status: 'success' }).expect(200);
    const after = await ops.get(t.body.id);
    expect(after.status).toBe('needs_review');
    expect(backup.calls.length).toBe(backupCalls);
  });

  it('webhook perdu : la vérification périodique rattrape', async () => {
    const u = await login('0758000013');
    const t = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000013', destOperator: 'mtn', destMsisdn: '0500000013', amount: 3_000 })
      .expect(201);
    provider.settle(`${t.body.id}:collect`, 'success'); // aucun webhook envoyé
    await ops.reconcilePending(0, new Date(Date.now() + 1_000));
    expect((await ops.get(t.body.id)).status).toBe('payout_pending');
  });

  it('refuse un montant qui n’est pas un multiple de 5', async () => {
    const u = await login('0758000014');
    await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000014', destOperator: 'mtn', destMsisdn: '0500000014', amount: 1_003 })
      .expect(400);
  });

  it('la même clé d’idempotence ne crée qu’un envoi', async () => {
    const u = await login('0558000001');
    const body = {
      idempotencyKey: idem(),
      pin: '1234',
      sourceOperator: 'mtn',
      sourceMsisdn: '0558000001',
      destOperator: 'moov',
      destMsisdn: '0102030405',
      amount: 2_000,
    };
    const a = await http().post('/transfers').set('Authorization', `Bearer ${u.token}`).send(body).expect(201);
    const b = await http().post('/transfers').set('Authorization', `Bearer ${u.token}`).send(body).expect(201);
    expect(b.body.id).toBe(a.body.id);
  });

  it('envoi en échec : le client est remboursé des frais et du montant', async () => {
    const u = await login('0158000002');
    const created = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({
        idempotencyKey: idem(),
        pin: '1234',
        sourceOperator: 'moov',
        sourceMsisdn: '0158000002',
        destOperator: 'orange',
        destMsisdn: '0700000000',
        amount: 5_000,
      })
      .expect(201);
    await webhook({ reference: `${created.body.id}:collect`, status: 'success' }).expect(200);
    await webhook({ reference: `${created.body.id}:payout`, status: 'failed', reason: 'Compte bénéficiaire inexistant' }).expect(200);
    expect((await ops.get(created.body.id)).status).toBe('refund_pending');
    expect(provider.calls.at(-1)).toMatchObject({ kind: 'payout', movement: { amount: 5_100, operator: 'moov', msisdn: '0158000002' } });
    await webhook({ reference: `${created.body.id}:refund`, status: 'success' }).expect(200);
    expect((await ops.get(created.body.id)).status).toBe('refunded');
    await expectLedgerBalanced();
  });

  it('mauvais PIN : refusé', async () => {
    const u = await login('0758000003');
    await http()
      .post('/withdrawals')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '9999', sourceOperator: 'orange', sourceMsisdn: '0758000003', amount: 1_000 })
      .expect(403);
  });

  it('retrait chez un agent : code, remise des espèces, commission', async () => {
    const client = await login('0758999999');
    const agent = await login('0505050505');
    await users.update({ id: agent.userId }, { role: Role.AGENT, agentShopName: 'Boutique Bamba' });

    const w = await http()
      .post('/withdrawals')
      .set('Authorization', `Bearer ${client.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758999999', amount: 15_000 })
      .expect(201);
    expect(w.body.withdrawalCode).toBeUndefined();
    await webhook({ reference: `${w.body.id}:collect`, status: 'success' }).expect(200);

    const view = await http().get(`/operations/${w.body.id}`).set('Authorization', `Bearer ${client.token}`).expect(200);
    expect(view.body.status).toBe('code_active');
    expect(view.body.withdrawalCode).toMatch(/^\d{6}$/);

    const redeemed = await http()
      .post('/agent/withdrawals/redeem')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ code: view.body.withdrawalCode, pin: '1234' })
      .expect(201);
    expect(redeemed.body).toMatchObject({ status: 'completed', cashToHandOver: 15_000 });

    // Le même code ne sert qu'une fois.
    await http()
      .post('/agent/withdrawals/redeem')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ code: view.body.withdrawalCode, pin: '1234' })
      .expect(404);

    const bal = await http().get('/agent/balances').set('Authorization', `Bearer ${agent.token}`).expect(200);
    expect(bal.body).toEqual({ float: 15_000, commissions: 75 });
    await expectLedgerBalanced();
  });

  it('dépôt chez un agent : float débité, versé au client', async () => {
    const agent = await users.findOneByOrFail({ phone: '0505050505' });
    const token = (await login('0505050505')).token;
    const d = await http()
      .post('/agent/deposits')
      .set('Authorization', `Bearer ${token}`)
      .send({ idempotencyKey: idem(), pin: '1234', destOperator: 'wave', destMsisdn: '0758999999', amount: 10_000 })
      .expect(201);
    expect(d.body.status).toBe('payout_pending');
    await webhook({ reference: `${d.body.id}:payout`, status: 'success' }).expect(200);
    expect((await ops.agentBalances(agent.id)).float).toBe(5_000);

    // Pas assez de float pour 6 000 FCFA.
    await http()
      .post('/agent/deposits')
      .set('Authorization', `Bearer ${token}`)
      .send({ idempotencyKey: idem(), pin: '1234', destOperator: 'wave', destMsisdn: '0758999999', amount: 6_000 })
      .expect(400);
    await expectLedgerBalanced();
  });

  it('un client ne peut pas utiliser le mode agent', async () => {
    const u = await login('0758123456');
    await http().get('/agent/balances').set('Authorization', `Bearer ${u.token}`).expect(400);
  });

  it('code expiré : remboursement automatique', async () => {
    const client = await login('0758777777');
    const w = await http()
      .post('/withdrawals')
      .set('Authorization', `Bearer ${client.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758777777', amount: 3_000 })
      .expect(201);
    await webhook({ reference: `${w.body.id}:collect`, status: 'success' }).expect(200);
    const expired = await ops.expireWithdrawalCodes(new Date(Date.now() + 16 * 60_000));
    expect(expired).toBe(1);
    expect((await ops.get(w.body.id)).status).toBe('refund_pending');
    await webhook({ reference: `${w.body.id}:refund`, status: 'success' }).expect(200);
    expect((await ops.get(w.body.id)).status).toBe('refunded');
    const own = await entries.find({ where: { journalId: w.body.id, account: Accounts.inTransit } });
    expect(own.reduce((sum, e) => sum + Number(e.amount), 0)).toBe(0);
    await expectLedgerBalanced();
  });

  it('environnement de test : /sandbox/advance fait avancer la dernière opération', async () => {
    const u = await login('0758000020');
    const t = await http()
      .post('/transfers')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ idempotencyKey: idem(), pin: '1234', sourceOperator: 'orange', sourceMsisdn: '0758000020', destOperator: 'wave', destMsisdn: '0700000020', amount: 4_000 })
      .expect(201);
    const a = await http().post('/sandbox/advance').send({}).expect(200);
    expect(a.body).toMatchObject({ operation: t.body.id, step: 'collect', status: 'payout_pending' });
    const b = await http().post('/sandbox/advance').send({}).expect(200);
    expect(b.body).toMatchObject({ operation: t.body.id, step: 'payout', status: 'completed' });
  });
});
