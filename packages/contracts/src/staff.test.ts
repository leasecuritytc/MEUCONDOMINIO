import { describe, expect, it } from 'vitest';
import { can } from './rbac.js';
import {
  accessWindowSchema,
  describeWindow,
  documentState,
  isWithinWindows,
  serviceCompanyInputSchema,
  staffAccessState,
  staffInputSchema,
  staffUpdateSchema,
} from './staff.js';

const win = (weekdays: number[], startTime: string, endTime: string) => accessWindowSchema.parse({ weekdays, startTime, endTime });
const base = { person: { fullName: 'Rita Diarista' }, scope: 'unit_staff', function: 'housekeeper', employmentType: 'freelancer', validFrom: '2026-12-01' };

describe('janela de acesso', () => {
  it('diarista seg/qua/sex 08–17h', () => {
    const w = [win([5, 1, 3, 3], '08:00', '17:00')];
    expect(w[0]!.weekdays).toEqual([1, 3, 5]);
    expect(isWithinWindows(w, 1, 8 * 60)).toBe(true);
    expect(isWithinWindows(w, 1, 17 * 60)).toBe(false);
    expect(isWithinWindows(w, 2, 10 * 60)).toBe(false);
    expect(describeWindow(w[0]!)).toBe('Seg, Qua, Sex · 08:00–17:00');
  });
  it('janela que vira a noite cobre o começo do dia seguinte', () => {
    const w = [win([5], '22:00', '06:00')];
    expect(isWithinWindows(w, 5, 23 * 60)).toBe(true);
    expect(isWithinWindows(w, 6, 5 * 60 + 59)).toBe(true);
    expect(isWithinWindows(w, 6, 6 * 60)).toBe(false);
    expect(isWithinWindows(w, 5, 5 * 60)).toBe(false);
    expect(isWithinWindows([win([6], '22:00', '06:00')], 0, 60)).toBe(true);
    expect(describeWindow(win([1, 2, 3, 4, 5], '22:00', '06:00'))).toBe('Seg a Sex · 22:00–06:00 (vira a noite)');
  });
  it('rejeita horário inválido, sem dias e início igual ao fim', () => {
    expect(accessWindowSchema.safeParse({ weekdays: [], startTime: '08:00', endTime: '09:00' }).success).toBe(false);
    expect(accessWindowSchema.safeParse({ weekdays: [1], startTime: '24:00', endTime: '09:00' }).success).toBe(false);
    expect(accessWindowSchema.safeParse({ weekdays: [1], startTime: '08:00', endTime: '08:00' }).success).toBe(false);
  });
});

describe('colaborador', () => {
  const w = [{ weekdays: [1, 3, 5], startTime: '08:00', endTime: '17:00' }];
  it('da unidade exige unidade; terceirizado exige empresa; ao menos uma janela', () => {
    const r = staffInputSchema.safeParse({ ...base, accessWindows: [] });
    expect(r.success).toBe(false);
    const issues = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(issues).toEqual(expect.arrayContaining(['accessWindows', 'unitId']));
    const o = staffInputSchema.safeParse({ ...base, scope: 'tenant_staff', function: 'doorman', employmentType: 'outsourced', accessWindows: w });
    expect(o.success ? [] : o.error.issues.map((i) => i.path.join('.'))).toEqual(['serviceCompanyId']);
  });
  it('limpa unidade e empresa que não se aplicam', () => {
    const v = staffInputSchema.parse({
      ...base,
      scope: 'tenant_staff',
      function: 'janitor',
      employmentType: 'clt',
      unitId: '00000000-0000-4000-8000-000000000001',
      serviceCompanyId: '00000000-0000-4000-8000-000000000002',
      accessWindows: w,
    });
    expect(v.unitId).toBeNull();
    expect(v.serviceCompanyId).toBeNull();
  });
  it('prestador eventual precisa de data de fim; fim não antes do início', () => {
    const p = staffInputSchema.safeParse({ ...base, scope: 'service_provider', function: 'technician', accessWindows: w });
    expect(p.success ? [] : p.error.issues.map((i) => i.path.join('.'))).toEqual(['validTo']);
    expect(staffUpdateSchema.safeParse({ version: 1, function: 'janitor', employmentType: 'clt', accessWindows: w, validFrom: '2026-12-10', validTo: '2026-12-01' }).success).toBe(false);
  });
  it('situação do acesso considera validade', () => {
    expect(staffAccessState({ status: 'active', validFrom: '2026-12-01', validTo: null }, '2026-12-01')).toBe('active');
    expect(staffAccessState({ status: 'active', validFrom: '2026-12-02', validTo: null }, '2026-12-01')).toBe('scheduled');
    expect(staffAccessState({ status: 'active', validFrom: '2026-11-01', validTo: '2026-11-30' }, '2026-12-01')).toBe('expired');
    expect(staffAccessState({ status: 'suspended', validFrom: '2026-11-01', validTo: null }, '2026-12-01')).toBe('suspended');
  });
});

describe('documentos e empresas', () => {
  it('alerta 30 dias antes do vencimento', () => {
    expect(documentState('2026-11-30', '2026-12-01')).toBe('expired');
    expect(documentState('2026-12-31', '2026-12-01')).toBe('expiring');
    expect(documentState('2027-01-01', '2026-12-01')).toBe('valid');
    expect(documentState(null, '2026-12-01')).toBe('no_expiry');
  });
  it('empresa: CNPJ válido e só dígitos; contrato coerente', () => {
    const c = serviceCompanyInputSchema.parse({ legalName: 'Limpa Tudo', cnpj: '04.252.011/0001-10', serviceType: 'Limpeza', contractStart: '2026-01-01' });
    expect(c.cnpj).toBe('04252011000110');
    expect(serviceCompanyInputSchema.safeParse({ legalName: 'X Y', cnpj: '11.111.111/1111-11', serviceType: 'Limpeza', contractStart: '2026-01-01' }).success).toBe(false);
    expect(serviceCompanyInputSchema.safeParse({ legalName: 'X Y', cnpj: '04252011000110', serviceType: 'Limpeza', contractStart: '2026-02-01', contractEnd: '2026-01-01' }).success).toBe(false);
  });
  it('RBAC: conselho e portaria leem; só a gestão grava', () => {
    expect(can(['council'], 'staff.read')).toBe(true);
    expect(can(['concierge'], 'staff.write')).toBe(false);
    expect(can(['manager'], 'staff.write')).toBe(true);
    expect(can(['owner'], 'staff.read')).toBe(false);
  });
});
