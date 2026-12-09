import { describe, expect, it } from 'vitest';
import { maskPlate, PRIVACY_VERSION, residentSignupSchema } from './index.js';

const base = {
  unitId: '7b0c4f1e-5d1a-4c55-9a3e-2b8f0c1d2e3f',
  people: [{ fullName: 'Ana Souza', relation: 'owner', phone: '(11) 91234-5678', isFinancialResponsible: true }],
  vehicles: [{ kind: 'car', plate: 'abc-1d23', model: 'Onix' }],
  acceptPrivacy: true,
  declareTruth: true,
  privacyVersion: PRIVACY_VERSION,
};

describe('cadastro do morador por link', () => {
  it('aceita o cadastro mínimo e normaliza placa e celular', () => {
    const r = residentSignupSchema.parse(base);
    expect(r.vehicles[0]!.plate).toBe('ABC1D23');
    expect(r.people[0]!.phone).toBe('11912345678');
  });

  it('exige proprietário ou inquilino e celular de contato na primeira pessoa', () => {
    const r = residentSignupSchema.safeParse({ ...base, people: [{ fullName: 'Filho Souza', relation: 'dependent' }] });
    expect(r.success).toBe(false);
    const msgs = r.error!.issues.map((i) => i.message);
    expect(msgs).toContain('Informe o proprietário ou o inquilino da unidade');
    expect(msgs).toContain('Informe um celular para contato');
  });

  it('só um responsável pelo pagamento, e nunca um dependente', () => {
    const two = residentSignupSchema.safeParse({
      ...base,
      people: [base.people[0], { fullName: 'Bruno Souza', relation: 'tenant', isFinancialResponsible: true }],
    });
    expect(two.success).toBe(false);
    const dep = residentSignupSchema.safeParse({
      ...base,
      people: [
        { ...base.people[0], isFinancialResponsible: false },
        { fullName: 'Caio Souza', relation: 'dependent', isFinancialResponsible: true },
      ],
    });
    expect(dep.error!.issues.some((i) => i.path.join('.') === 'people.1.isFinancialResponsible')).toBe(true);
  });

  it('placa inválida ou repetida é recusada; bicicleta não precisa de placa', () => {
    expect(residentSignupSchema.safeParse({ ...base, vehicles: [{ kind: 'car', plate: '123' }] }).success).toBe(false);
    expect(residentSignupSchema.safeParse({ ...base, vehicles: [base.vehicles[0], { kind: 'motorcycle', plate: 'ABC1D23' }] }).success).toBe(false);
    expect(residentSignupSchema.parse({ ...base, vehicles: [{ kind: 'bicycle', plate: 'qualquer' }] }).vehicles[0]!.plate).toBeUndefined();
  });

  it('sem aceite da privacidade não envia', () => {
    expect(residentSignupSchema.safeParse({ ...base, acceptPrivacy: false }).success).toBe(false);
  });

  it('mascara a placa nas listas', () => {
    expect(maskPlate('ABC1D23')).toBe('ABC•••3');
  });
});
