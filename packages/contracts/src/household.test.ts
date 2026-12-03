import { describe, expect, it } from 'vitest';
import { can } from './rbac.js';
import { myWord, newWord, defaultLabels, effectiveDeclared, effectiveLabels, hasResidents, householdInputSchema, pluralize, tenantProfileSchema } from './household.js';

describe('nomenclatura dinâmica', () => {
  it('padrão por subtipo e por segmento', () => {
    expect(defaultLabels('condominium', 'vertical')).toEqual({ structure: 'Torre', unit: 'Apartamento' });
    expect(defaultLabels('condominium', 'horizontal')).toEqual({ structure: 'Quadra', unit: 'Casa' });
    expect(defaultLabels('condominium', 'allotment').unit).toBe('Lote');
    expect(defaultLabels('business', 'restaurant')).toEqual({ structure: 'Filial', unit: 'Setor' });
    expect(defaultLabels('condominium', 'inexistente')).toEqual({ structure: 'Bloco', unit: 'Unidade' });
  });
  it('rótulo próprio vence o padrão, vazio volta ao padrão', () => {
    expect(effectiveLabels({ segment: 'condominium', subtype: 'vertical', labelUnit: 'Flat' })).toEqual({ structure: 'Torre', unit: 'Flat' });
    expect(effectiveLabels({ segment: 'condominium', subtype: 'vertical', labelUnit: '  ' }).unit).toBe('Apartamento');
  });
  it('plural em português', () => {
    expect(['Casa', 'Setor', 'Lote', 'Salão', 'Apartamento', 'Quadra'].map(pluralize)).toEqual(['Casas', 'Setores', 'Lotes', 'Salões', 'Apartamentos', 'Quadras']);
  });
  it('Novo/Nova concorda com o rótulo', () => {
    expect(['Casa', 'Flat', 'Sala', 'Lote', 'Apartamento'].map(newWord)).toEqual(['Nova', 'Novo', 'Nova', 'Novo', 'Novo']);
    expect(['Casa', 'Apartamento'].map(myWord)).toEqual(['Minha', 'Meu']);
  });
  it('empresa não tem moradores', () => {
    expect(hasResidents('business')).toBe(false);
    expect(hasResidents('condominium')).toBe(true);
  });
  it('perfil: vazio vira nulo e rótulo tem limite', () => {
    expect(tenantProfileSchema.parse({ tradeName: '', labelUnit: '' })).toMatchObject({ tradeName: null, labelUnit: null });
    const once = tenantProfileSchema.parse({ labelUnit: 'Flat' });
    expect(tenantProfileSchema.parse(once)).toEqual(once);
    expect(tenantProfileSchema.safeParse({ labelUnit: 'x'.repeat(31) }).success).toBe(false);
  });
});

describe('composição do lar', () => {
  it('declarado nunca fica abaixo dos cadastrados', () => {
    expect(effectiveDeclared(2, 3)).toBe(3);
    expect(effectiveDeclared(5, 3)).toBe(5);
    expect(effectiveDeclared(null, 0)).toBe(0);
  });
  it('limites da quantidade declarada', () => {
    expect(householdInputSchema.safeParse({ declaredCount: 31 }).success).toBe(false);
    expect(householdInputSchema.safeParse({ declaredCount: -1 }).success).toBe(false);
    expect(householdInputSchema.safeParse({ declaredCount: 2.5 }).success).toBe(false);
    expect(householdInputSchema.safeParse({ occupancyStatus: 'vacant', declaredCount: 0 }).success).toBe(true);
  });
});

describe('RBAC da própria unidade', () => {
  it('titulares leem e editam; dependente só lê; gestão não precisa dela', () => {
    expect(can(['owner'], 'own_unit.write')).toBe(true);
    expect(can(['tenant_resident'], 'own_unit.write')).toBe(true);
    expect(can(['dependent'], 'own_unit.read')).toBe(true);
    expect(can(['dependent'], 'own_unit.write')).toBe(false);
    expect(can(['concierge'], 'own_unit.read')).toBe(false);
    expect(can(['syndic'], 'own_unit.read')).toBe(false);
    expect(can(['platform_admin'], 'own_unit.write')).toBe(true);
  });
});
