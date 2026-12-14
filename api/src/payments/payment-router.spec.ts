import { ConfigService } from '@nestjs/config';
import { Operator } from '../operators/operator';
import { ProviderError } from './payment-provider';
import { PaymentRouter } from './payment-router';
import { SandboxProvider } from './sandbox.provider';

const movement = { reference: 'op:payout', operator: Operator.WAVE, msisdn: '0700000000', amount: 1_000, description: 't' };

function setup(routes?: object) {
  const a = new SandboxProvider('s', 'a');
  const b = new SandboxProvider('s', 'b', [Operator.ORANGE, Operator.WAVE]);
  const c = new SandboxProvider('s', 'c', [Operator.MTN]);
  const config = new ConfigService(routes ? { PAYMENT_ROUTES: JSON.stringify(routes) } : {});
  return { a, b, c, router: new PaymentRouter([a, b, c], config) };
}

describe('PaymentRouter', () => {
  it('suit l’ordre par défaut et ignore les agrégateurs qui ne gèrent pas le réseau', () => {
    const { router } = setup();
    expect(router.candidates('payout', Operator.WAVE).map((p) => p.name)).toEqual(['a', 'b']);
    expect(router.candidates('payout', Operator.MTN).map((p) => p.name)).toEqual(['a', 'c']);
  });

  it('applique les règles de routage par réseau', () => {
    const { router } = setup({ payout: { wave: ['b', 'a'], default: ['c'] } });
    expect(router.candidates('payout', Operator.WAVE).map((p) => p.name)).toEqual(['b', 'a']);
    expect(router.candidates('payout', Operator.MTN).map((p) => p.name)).toEqual(['c']);
  });

  it('bascule si le premier refuse ou est injoignable', async () => {
    const { a, router } = setup();
    a.failNext = 'refused';
    expect((await router.payout(movement)).provider).toBe('b');
    a.failNext = 'unreachable';
    expect((await router.payout(movement)).provider).toBe('b');
  });

  it('ne bascule pas si l’issue est inconnue', async () => {
    const { a, b, router } = setup();
    a.failNext = 'timeout';
    await expect(router.payout(movement)).rejects.toMatchObject({ executed: 'unknown' });
    expect(b.calls).toHaveLength(0);
  });

  it('met en pause un agrégateur après 3 échecs de suite', async () => {
    const { a, router } = setup();
    for (let i = 0; i < 3; i++) {
      a.failNext = 'unreachable';
      await router.payout(movement);
    }
    expect(router.candidates('payout', Operator.WAVE).map((p) => p.name)).toEqual(['b']);
    expect(router.candidates('payout', Operator.WAVE, Date.now() + 61_000).map((p) => p.name)).toEqual(['a', 'b']);
  });

  it('échoue proprement si tous échouent', async () => {
    const { a, b, router } = setup();
    a.failNext = 'unreachable';
    b.failNext = 'refused';
    const err = await router.payout(movement).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.executed).toBe(false);
  });
});
