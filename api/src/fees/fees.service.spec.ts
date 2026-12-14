import { FeesService } from './fees.service';

describe('FeesService.compute', () => {
  it('applique le minimum', () => {
    expect(FeesService.compute(5_000, 100, 100)).toEqual({ amount: 5_000, fee: 100, total: 5_100 });
  });

  it('arrondit pour que le total soit un multiple de 5 FCFA', () => {
    expect(FeesService.compute(10_050, 100, 100)).toEqual({ amount: 10_050, fee: 105, total: 10_155 });
  });

  it('refuse les montants non entiers ou nuls', () => {
    expect(() => FeesService.compute(0, 100, 100)).toThrow();
    expect(() => FeesService.compute(10.5, 100, 100)).toThrow();
  });
});
