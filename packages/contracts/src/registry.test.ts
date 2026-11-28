import { describe, expect, it } from 'vitest';
import { generateUnitCodes, maskCPF, occupancyInputSchema, personInputSchema, unitBulkSchema, unitInputSchema, vehicleInputSchema } from './registry.js';

describe('gerador de unidades', () => {
  it('andares com 2 dígitos', () => {
    const r = generateUnitCodes(unitBulkSchema.parse({ mode: 'floors', floorFrom: 1, floorTo: 2, unitsPerFloor: 3 }));
    expect(r.map((u) => u.code)).toEqual(['101', '102', '103', '201', '202', '203']);
    expect(r[3]!.floor).toBe(2);
  });
  it('térreo e subsolo', () => {
    const r = generateUnitCodes(unitBulkSchema.parse({ mode: 'floors', floorFrom: -1, floorTo: 0, unitsPerFloor: 1 }));
    expect(r.map((u) => u.code)).toEqual(['S101', 'T01']);
  });
  it('casas em sequência com prefixo e zeros', () => {
    const r = generateUnitCodes(unitBulkSchema.parse({ mode: 'sequence', prefix: 'Casa ', from: 8, to: 10, pad: 2 }));
    expect(r.map((u) => u.code)).toEqual(['Casa 08', 'Casa 09', 'Casa 10']);
  });
});

describe('schemas do cadastro', () => {
  it('área aceita vírgula e vira texto decimal (sem float)', () => {
    expect(unitInputSchema.parse({ code: '101', kind: 'apartment', areaM2: '54,3' }).areaM2).toBe('54.3');
    expect(unitInputSchema.safeParse({ code: '101', kind: 'apartment', areaM2: '54,333' }).success).toBe(false);
  });
  it('pessoa: CPF opcional, validado e só dígitos', () => {
    expect(personInputSchema.parse({ fullName: 'Ana', cpf: '529.982.247-25' }).cpf).toBe('52998224725');
    expect(personInputSchema.safeParse({ fullName: 'Ana', cpf: '111.111.111-11' }).success).toBe(false);
    expect(personInputSchema.parse({ fullName: 'Ana', cpf: '', email: '' })).toMatchObject({ cpf: undefined, email: undefined });
  });
  it('vínculo exige pessoa existente OU nova, não as duas', () => {
    expect(occupancyInputSchema.safeParse({ relation: 'owner' }).success).toBe(false);
    expect(occupancyInputSchema.safeParse({ relation: 'owner', person: { fullName: 'Ana' } }).success).toBe(true);
  });
  it('placa Mercosul e antiga; bicicleta sem placa', () => {
    expect(vehicleInputSchema.parse({ kind: 'car', plate: 'abc-1d23' }).plate).toBe('ABC1D23');
    expect(vehicleInputSchema.safeParse({ kind: 'car', plate: 'AB123' }).success).toBe(false);
    expect(vehicleInputSchema.safeParse({ kind: 'bicycle' }).success).toBe(true);
  });
  it('CPF mascarado', () => {
    expect(maskCPF('52998224725')).toBe('***.982.247-**');
  });
});
