import { Operator, detectNetwork, normalizeMsisdn, toInternational } from './operator';

describe('numéros ivoiriens', () => {
  it('normalise les différents formats', () => {
    expect(normalizeMsisdn('07 58 12 34 56')).toBe('0758123456');
    expect(normalizeMsisdn('+225 05 01 02 03 04')).toBe('0501020304');
    expect(toInternational('0102030405')).toBe('2250102030405');
  });

  it('refuse un numéro invalide', () => {
    expect(() => normalizeMsisdn('12345')).toThrow();
    expect(() => normalizeMsisdn('0858123456')).toThrow();
  });

  it('détecte le réseau par le préfixe', () => {
    expect(detectNetwork('0758123456')).toBe(Operator.ORANGE);
    expect(detectNetwork('0558123456')).toBe(Operator.MTN);
    expect(detectNetwork('0158123456')).toBe(Operator.MOOV);
  });
});
