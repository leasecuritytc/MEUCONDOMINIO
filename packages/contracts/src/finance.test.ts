import { describe, expect, it } from 'vitest';
import { cents } from './money.js';
import {
  agingBucket,
  daysBetween,
  effectiveChargeStatus,
  financeSettingsSchema,
  nextChargeStatus,
  periodInputSchema,
  splitPeriod,
  type SplitUnit,
} from './finance.js';

const u = (n: number, f: string | null, a: string | null = null): SplitUnit => ({ unitId: `u${n}`, label: `Apto ${n}`, idealFraction: f, areaM2: a });
const sum = (r: { lines: { amountCents: number }[] }) => r.lines.reduce((a, l) => a + l.amountCents, 0);

describe('rateio', () => {
  it('fração ideal: soma exata e centavos para o maior resto', () => {
    const units = [u(1, '0.33333333'), u(2, '0.33333333'), u(3, '0.33333334')];
    const r = splitPeriod('ideal_fraction', cents(100_000), units);
    expect(r.problems).toEqual([]);
    expect(sum(r)).toBe(100_000);
    expect(r.lines.map((l) => l.amountCents).sort()).toEqual([33333, 33333, 33334]);
  });
  it('igualitário: 1000,01 entre 3 soma exatamente', () => {
    const r = splitPeriod('equal', cents(100_001), [u(1, null), u(2, null), u(3, null)]);
    expect(sum(r)).toBe(100_001);
    expect(Math.max(...r.lines.map((l) => l.amountCents)) - Math.min(...r.lines.map((l) => l.amountCents))).toBe(1);
  });
  it('por área proporcional', () => {
    const r = splitPeriod('area', cents(30_000), [u(1, null, '50.00'), u(2, null, '100.00')]);
    expect(r.lines.map((l) => l.amountCents)).toEqual([10_000, 20_000]);
  });
  it('bloqueia quando falta fração ou a soma não fecha 1', () => {
    expect(splitPeriod('ideal_fraction', cents(1000), [u(1, '0.5'), u(2, null)]).problems[0]).toMatch(/sem fração ideal/);
    expect(splitPeriod('ideal_fraction', cents(1000), [u(1, '0.5'), u(2, '0.4')]).problems[0]).toMatch(/deveria ser 1/);
    expect(splitPeriod('area', cents(1000), [u(1, null, null)]).problems[0]).toMatch(/sem área/);
    expect(splitPeriod('equal', cents(1000), []).problems[0]).toMatch(/Nenhuma unidade/);
  });
  it('propriedade: a soma é sempre o total, para totais e pesos variados', () => {
    for (const total of [1, 7, 99_999, 123_456_789]) {
      for (const n of [1, 2, 3, 7, 50]) {
        const units = Array.from({ length: n }, (_, i) => u(i, null, String(10 + ((i * 37) % 90))));
        expect(sum(splitPeriod('area', cents(total), units))).toBe(total);
      }
    }
  });
});

describe('estados da cobrança (webhook fora de ordem)', () => {
  it('fluxo normal', () => {
    expect(nextChargeStatus('pending', 'PAYMENT_CONFIRMED')).toBe('confirmed');
    expect(nextChargeStatus('confirmed', 'PAYMENT_RECEIVED')).toBe('received');
    expect(nextChargeStatus('overdue', 'PAYMENT_RECEIVED', { late: true })).toBe('received_late');
    expect(nextChargeStatus('pending', 'PAYMENT_OVERDUE')).toBe('overdue');
  });
  it('nunca regride: pago não volta a atrasado nem a confirmado', () => {
    expect(nextChargeStatus('received', 'PAYMENT_OVERDUE')).toBeNull();
    expect(nextChargeStatus('received', 'PAYMENT_CONFIRMED')).toBeNull();
    expect(nextChargeStatus('received', 'PAYMENT_RECEIVED')).toBeNull();
    expect(nextChargeStatus('received_late', 'PAYMENT_OVERDUE')).toBeNull();
  });
  it('cancelado, estornado e renegociado são finais', () => {
    for (const s of ['cancelled', 'refunded', 'renegotiated'] as const) for (const e of ['PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED']) expect(nextChargeStatus(s, e)).toBeNull();
  });
  it('estorno só de cobrança paga; exclusão só de cobrança não paga', () => {
    expect(nextChargeStatus('received', 'PAYMENT_REFUNDED')).toBe('refunded');
    expect(nextChargeStatus('pending', 'PAYMENT_REFUNDED')).toBeNull();
    expect(nextChargeStatus('received', 'PAYMENT_DELETED')).toBeNull();
    expect(nextChargeStatus('pending', 'PAYMENT_DELETED')).toBe('cancelled');
  });
  it('evento desconhecido não muda nada', () => {
    expect(nextChargeStatus('pending', 'PAYMENT_UPDATED')).toBeNull();
  });
  it('a vencer que venceu conta como atrasada', () => {
    expect(effectiveChargeStatus('pending', '2026-11-30', '2026-12-01')).toBe('overdue');
    expect(effectiveChargeStatus('pending', '2026-12-01', '2026-12-01')).toBe('pending');
    expect(effectiveChargeStatus('received', '2026-01-01', '2026-12-01')).toBe('received');
  });
});

describe('aging e dias', () => {
  it('faixas', () => {
    expect([0, 30, 31, 60, 61, 90, 91, 400].map(agingBucket)).toEqual(['0-30', '0-30', '31-60', '31-60', '61-90', '61-90', '90+', '90+']);
    expect(daysBetween('2026-11-01', '2026-12-01')).toBe(30);
  });
});

describe('validações', () => {
  it('multa e juros dentro do Código Civil', () => {
    const ok = { dueDay: 10, fineBp: 200, interestBp: 100, discountBp: 0, discountDays: 0 };
    expect(financeSettingsSchema.safeParse(ok).success).toBe(true);
    expect(financeSettingsSchema.safeParse({ ...ok, fineBp: 201 }).success).toBe(false);
    expect(financeSettingsSchema.safeParse({ ...ok, interestBp: 101 }).success).toBe(false);
    expect(financeSettingsSchema.safeParse({ ...ok, discountBp: 500 }).success).toBe(false);
  });
  it('competência: centavos inteiros, nunca float', () => {
    const p = { competence: '2026-12', description: 'Taxa de dezembro', kind: 'ordinary', method: 'equal', dueDate: '2026-12-10' };
    expect(periodInputSchema.safeParse({ ...p, totalCents: 1_000_000 }).success).toBe(true);
    expect(periodInputSchema.safeParse({ ...p, totalCents: 10000.5 }).success).toBe(false);
    expect(periodInputSchema.safeParse({ ...p, totalCents: 0 }).success).toBe(false);
    expect(periodInputSchema.safeParse({ ...p, totalCents: 100, competence: '2026-13' }).success).toBe(false);
  });
});
