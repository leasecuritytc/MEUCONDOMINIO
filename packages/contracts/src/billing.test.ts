import { describe, expect, it } from 'vitest';
import { billingAllows, computeInvoice, daysOverdue, DEFAULT_DUNNING, entitlementsFor, prorata, subscriptionStatusFor, contractInputSchema, catalogItemInputSchema, type ContractItem } from './billing.js';

const plan: ContractItem = { code: 'pro', kind: 'plan', name: 'Plano Pro', unitPriceCents: 300, floorCents: 25000, includedQty: 0, overageCents: 0, entitlements: ['finance', 'maintenance'] };
const wa: ContractItem = { code: 'wa', kind: 'addon_metered', name: 'WhatsApp', unitPriceCents: 5000, floorCents: 0, includedQty: 100, overageCents: 40, entitlements: ['channel.whatsapp'], meter: 'whatsapp_conversation' };
const cam: ContractItem = { code: 'cftv', kind: 'service_recurring', name: 'Monitoramento CFTV', unitPriceCents: 90000, floorCents: 0, includedQty: 0, overageCents: 0, entitlements: [] };
const setup: ContractItem = { code: 'setup', kind: 'service_one_time', name: 'Implantação', unitPriceCents: 100000, floorCents: 0, includedQty: 0, overageCents: 0, entitlements: [], installments: 3 };
const base = { discountBp: 0, usage: {} };

describe('computeInvoice', () => {
  it('usa o mínimo do plano quando unidades×preço é menor', () => {
    const r = computeInvoice({ ...base, items: [plan], contractedUnits: 50, activeUnits: 50 });
    expect(r.totalCents).toBe(25000);
    expect(r.lines[0]?.label).toContain('mínimo do plano');
  });
  it('cobra unidades×preço quando maior que o mínimo', () => {
    expect(computeInvoice({ ...base, items: [plan], contractedUnits: 200, activeUnits: 200 }).totalCents).toBe(60000);
  });
  it('cobra o maior entre contratadas e ativas; alerta acima de 5%', () => {
    const a = computeInvoice({ ...base, items: [plan], contractedUnits: 200, activeUnits: 209 });
    expect(a.billedUnits).toBe(209);
    expect(a.unitsAlert).toBe(false);
    const b = computeInvoice({ ...base, items: [plan], contractedUnits: 200, activeUnits: 211 });
    expect(b.unitsAlert).toBe(true);
    expect(computeInvoice({ ...base, items: [plan], contractedUnits: 200, activeUnits: 150 }).billedUnits).toBe(200);
  });
  it('cobra excedente do add-on medido só acima da franquia', () => {
    const r = computeInvoice({ ...base, items: [plan, wa], contractedUnits: 200, activeUnits: 200, usage: { whatsapp_conversation: 130 } });
    expect(r.totalCents).toBe(60000 + 5000 + 30 * 40);
    expect(computeInvoice({ ...base, items: [plan, wa], contractedUnits: 200, activeUnits: 200, usage: { whatsapp_conversation: 90 } }).totalCents).toBe(65000);
  });
  it('parcela serviço pontual com soma exata', () => {
    const t = [1, 2, 3].map((n) => computeInvoice({ ...base, items: [plan, setup], contractedUnits: 200, activeUnits: 200, oneTimeInstallment: { setup: n } }).totalCents - 60000);
    expect(t.reduce((a, b) => a + b, 0)).toBe(100000);
    expect(computeInvoice({ ...base, items: [plan, setup], contractedUnits: 200, activeUnits: 200 }).totalCents).toBe(60000);
  });
  it('desconto em pontos-base não incide sobre parcela única e total = soma das linhas', () => {
    const r = computeInvoice({ ...base, discountBp: 1000, items: [plan, cam, setup], contractedUnits: 200, activeUnits: 200, oneTimeInstallment: { setup: 1 } });
    const d = r.lines.find((l) => l.kind === 'discount');
    expect(d?.totalCents).toBe(-15000);
    expect(r.totalCents).toBe(r.lines.reduce((a, l) => a + l.totalCents, 0));
    expect(Number.isInteger(r.totalCents)).toBe(true);
  });
  it('exige exatamente um plano', () => {
    expect(() => computeInvoice({ ...base, items: [cam], contractedUnits: 10, activeUnits: 10 })).toThrow();
    expect(() => computeInvoice({ ...base, items: [plan, plan], contractedUnits: 10, activeUnits: 10 })).toThrow();
  });
  it('pró-rata do primeiro ciclo', () => {
    expect(computeInvoice({ ...base, items: [plan], contractedUnits: 200, activeUnits: 200, cycleFractionBp: 5000 }).totalCents).toBe(30000);
  });
});

describe('prorata, direitos e inadimplência', () => {
  it('prorata arredonda para baixo e downgrade não gera cobrança', () => {
    expect(prorata(10000, 10, 30)).toBe(3333);
    expect(prorata(-5000, 10, 30)).toBe(0);
    expect(() => prorata(100, 31, 30)).toThrow();
  });
  it('direitos são a união ordenada e sem repetição', () => {
    expect(entitlementsFor([plan, wa, plan])).toEqual(['channel.whatsapp', 'finance', 'maintenance']);
  });
  it('status por dias de atraso segue a política', () => {
    const p = DEFAULT_DUNNING;
    expect([0, 14, 15, 29, 30, 59, 60].map((d) => subscriptionStatusFor(d, p))).toEqual(['active', 'active', 'past_due', 'past_due', 'restricted', 'restricted', 'suspended']);
    expect(subscriptionStatusFor(70, p, { graceActive: true })).toBe('past_due');
    expect(daysOverdue('2026-11-10', '2026-11-05')).toBe(0);
    expect(daysOverdue('2026-11-10', '2026-11-25')).toBe(15);
  });
  it('inadimplência nunca bloqueia acesso físico, portaria nem aviso urgente', () => {
    for (const s of ['trial', 'active', 'past_due', 'restricted', 'suspended', 'cancelled'] as const) {
      for (const a of ['physical_access', 'portaria', 'urgent_notice', 'regularize', 'export'] as const) expect(billingAllows(s, a)).toBe(true);
    }
    expect(billingAllows('restricted', 'new_period')).toBe(false);
    expect(billingAllows('suspended', 'manage_write')).toBe(false);
    expect(billingAllows('past_due', 'new_period')).toBe(true);
  });
});

describe('schemas', () => {
  it('prazos precisam crescer e itens não repetem', () => {
    const ok = { startsOn: '2026-12-01', unitsContracted: 100, items: [{ code: 'pro' }] };
    expect(contractInputSchema.safeParse(ok).success).toBe(true);
    expect(contractInputSchema.safeParse({ ...ok, pastDueDays: 30, restrictedDays: 20 }).success).toBe(false);
    expect(contractInputSchema.safeParse({ ...ok, items: [{ code: 'pro' }, { code: 'pro' }] }).success).toBe(false);
    expect(contractInputSchema.safeParse({ ...ok, billingDay: 29 }).success).toBe(false);
  });
  it('catálogo: mínimo só no plano e medidor obrigatório no add-on medido', () => {
    const b = { code: 'x_item', name: 'Item', unitPriceCents: 100 };
    expect(catalogItemInputSchema.safeParse({ ...b, kind: 'addon_fixed', floorCents: 5 }).success).toBe(false);
    expect(catalogItemInputSchema.safeParse({ ...b, kind: 'addon_metered' }).success).toBe(false);
    expect(catalogItemInputSchema.safeParse({ ...b, kind: 'addon_metered', meter: 'sms', includedQty: 10, overageCents: 5 }).success).toBe(true);
  });
});
