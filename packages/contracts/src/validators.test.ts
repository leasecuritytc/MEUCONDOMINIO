import { describe, expect, it } from 'vitest';
import { isValidCNPJ, isValidCPF, isValidPlate, normalizePlate } from './validators.js';

describe('isValidCPF', () => {
  it.each(['529.982.247-25', '52998224725', '111.444.777-35'])('aceita %s', (v) => {
    expect(isValidCPF(v)).toBe(true);
  });
  it.each(['529.982.247-24', '111.111.111-11', '123', '', '5299822472a'])('rejeita %s', (v) => {
    expect(isValidCPF(v)).toBe(false);
  });
});

describe('isValidCNPJ', () => {
  it.each(['11.222.333/0001-81', '11222333000181', '45.723.174/0001-10'])('aceita %s', (v) => {
    expect(isValidCNPJ(v)).toBe(true);
  });
  it.each(['11.222.333/0001-80', '00.000.000/0000-00', '1122233300018'])('rejeita %s', (v) => {
    expect(isValidCNPJ(v)).toBe(false);
  });
});

describe('placas', () => {
  it('normaliza e valida padrão antigo e Mercosul', () => {
    expect(normalizePlate('abc-1234')).toBe('ABC1234');
    expect(isValidPlate('abc-1234')).toBe(true);
    expect(isValidPlate('BRA2E19')).toBe(true);
    expect(isValidPlate('AB12345')).toBe(false);
  });
});
