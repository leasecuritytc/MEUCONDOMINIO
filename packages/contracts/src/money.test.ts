import { describe, expect, it } from 'vitest';
import { allocate, cents } from './money.js';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('allocate (rateio em centavos)', () => {
  it('fecha exatamente o total com pesos iguais e resto', () => {
    const r = allocate(cents(100), [1, 1, 1]);
    expect(sum(r)).toBe(100);
    expect(r).toEqual([34, 33, 33]);
  });

  it('rateia por fração ideal com 6 casas e soma exata', () => {
    const fractions = ['0.333333', '0.333333', '0.333334'];
    const r = allocate(cents(1_523_401), fractions);
    expect(sum(r)).toBe(1_523_401);
  });

  it('mantém soma exata em 1.000 unidades com frações irregulares', () => {
    const weights = Array.from({ length: 1000 }, (_, i) => String(1 + (i % 7)));
    const r = allocate(cents(15_234_000), weights);
    expect(sum(r)).toBe(15_234_000);
    expect(r.every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
  });

  it('rejeita centavos não inteiros e pesos inválidos', () => {
    expect(() => cents(10.5)).toThrow();
    expect(() => allocate(cents(100), ['-1'])).toThrow();
    expect(() => allocate(cents(100), [0, 0])).toThrow();
  });
});
