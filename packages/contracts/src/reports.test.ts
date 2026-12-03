import { describe, expect, it } from 'vitest';
import { REPORT_SECTIONS, findPiiKeys, formatReportValue, ratioBp, reportCloseSchema, reportGenerateSchema, reportRequestInputSchema, sectionsFor } from './reports.js';

const ok = { kind: 'financeiro', purpose: 'Prestação de contas na assembleia', periodFrom: '2026-01-01', periodTo: '2026-06-30' };

describe('relatórios sob solicitação (ADR-0022)', () => {
  it('consultoria traz todas as seções; os demais, só a sua', () => {
    expect(sectionsFor('consultoria')).toEqual(REPORT_SECTIONS);
    expect(sectionsFor('financeiro')).toEqual(['financeiro']);
  });

  it('solicitação exige finalidade e período válido de até 5 anos', () => {
    expect(reportRequestInputSchema.safeParse(ok).success).toBe(true);
    expect(reportRequestInputSchema.safeParse({ ...ok, purpose: 'curto' }).success).toBe(false);
    expect(reportRequestInputSchema.safeParse({ ...ok, periodTo: '2025-12-31' }).success).toBe(false);
    expect(reportRequestInputSchema.safeParse({ ...ok, periodFrom: '2020-01-01', periodTo: '2026-01-01' }).success).toBe(false);
    expect(reportRequestInputSchema.safeParse({ ...ok, periodFrom: '2026-13-01' }).success).toBe(false);
  });

  it('geração exige condomínio', () => {
    expect(reportGenerateSchema.safeParse({ kind: 'cadastro', periodFrom: '2026-01-01', periodTo: '2026-01-31' }).success).toBe(false);
    expect(reportGenerateSchema.safeParse({ tenantId: '2f1d6f0e-4a8f-4a39-9a40-1f1d1b0f8a11', kind: 'cadastro', periodFrom: '2026-01-01', periodTo: '2026-01-31' }).success).toBe(true);
  });

  it('encerramento exige nota', () => {
    expect(reportCloseSchema.safeParse({ outcome: 'delivered', note: '' }).success).toBe(false);
    expect(reportCloseSchema.safeParse({ outcome: 'delivered', note: 'Enviado por e-mail ao síndico' }).success).toBe(true);
  });

  it('percentual em pontos-base com inteiros; denominador zero não vira número', () => {
    expect(ratioBp(1, 3)).toBe(3333);
    expect(ratioBp(5, 0)).toBeNull();
    expect(formatReportValue(3333, 'bp')).toBe('33,3%');
    expect(formatReportValue(123456, 'cents')).toMatch(/1\.234,56/);
    expect(formatReportValue(null, 'count')).toBe('—');
  });

  it('detecta campo pessoal em qualquer nível do conteúdo', () => {
    expect(findPiiKeys({ sections: [{ metrics: [{ key: 'units' }] }] })).toEqual([]);
    expect(findPiiKeys({ a: { b: [{ cpf: '1' }] }, email: 'x' })).toEqual(['.a.b[0].cpf', '.email']);
    expect(findPiiKeys({ tenant: { cnpj: '1' } })).toEqual([]);
  });
});
