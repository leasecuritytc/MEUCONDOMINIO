import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAINTENANCE_SETTINGS as S,
  describeWorkOrderEvent,
  WO_STATUSES,
  WO_TRANSITIONS,
  addInterval,
  approvalRequirement,
  canApproveWorkOrder,
  canTransition,
  documentInputSchema,
  documentStatus,
  dueOccurrences,
  maintenanceSettingsSchema,
  nextOccurrences,
  submitBlockers,
  supplierInputSchema,
  warrantyUntil,
} from './maintenance.js';

describe('recorrência', () => {
  it('mensal e anual com fim de mês', () => {
    expect(addInterval('2026-01-31', 'month', 1)).toBe('2026-02-28');
    expect(addInterval('2028-01-31', 'month', 1)).toBe('2028-02-29');
    expect(addInterval('2028-02-29', 'year', 1)).toBe('2029-02-28');
    expect(addInterval('2026-11-15', 'month', 3)).toBe('2027-02-15');
    expect(addInterval('2026-12-01', 'week', 2)).toBe('2026-12-15');
  });
  it('a âncora do dia não deriva (31/01, 28/02, 31/03)', () => {
    expect(nextOccurrences('2026-01-31', 'month', 1, 4)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('vencimentos devidos respeitam a antecedência e param no primeiro futuro', () => {
    expect(dueOccurrences('2026-12-20', 'month', 1, 15, '2026-12-05')).toEqual(['2026-12-20']);
    expect(dueOccurrences('2026-12-20', 'month', 1, 15, '2026-12-04')).toEqual([]);
    // atrasado há 3 meses: cobra os 3 que ficaram para trás + o próximo dentro da antecedência
    expect(dueOccurrences('2026-09-10', 'month', 1, 15, '2026-12-01')).toEqual(['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10']);
  });
});

describe('documentos de conformidade', () => {
  it('em dia, vencendo (60/30/7) e vencido', () => {
    expect(documentStatus('2027-03-01', '2026-12-01')).toMatchObject({ status: 'valid', band: null });
    expect(documentStatus('2027-01-30', '2026-12-01')).toMatchObject({ status: 'expiring', band: 60 });
    expect(documentStatus('2026-12-31', '2026-12-01')).toMatchObject({ status: 'expiring', band: 30 });
    expect(documentStatus('2026-12-08', '2026-12-01')).toMatchObject({ status: 'expiring', band: 7 });
    expect(documentStatus('2026-12-01', '2026-12-01')).toMatchObject({ status: 'expiring', daysLeft: 0 });
    expect(documentStatus('2026-11-30', '2026-12-01')).toMatchObject({ status: 'expired', band: 0 });
  });
  it('validade depois da emissão', () => {
    const d = { kind: 'avcb', title: 'AVCB 2026', issuedAt: '2026-01-10', expiresAt: '2027-01-10' };
    expect(documentInputSchema.safeParse(d).success).toBe(true);
    expect(documentInputSchema.safeParse({ ...d, expiresAt: '2026-01-10' }).success).toBe(false);
  });
});

describe('níveis de aprovação e cotações', () => {
  it('limites são "acima de"', () => {
    expect(approvalRequirement(200_000, S)).toEqual({ level: 'syndic', needsQuotes: false, minQuotes: 0 });
    expect(approvalRequirement(200_001, S)).toEqual({ level: 'syndic', needsQuotes: true, minQuotes: 3 });
    expect(approvalRequirement(1_000_000, S).level).toBe('syndic');
    expect(approvalRequirement(1_000_001, S).level).toBe('council');
    const t = { ...S, assemblyCeilingCents: 5_000_000 };
    expect(approvalRequirement(5_000_000, t).level).toBe('council');
    expect(approvalRequirement(5_000_001, t).level).toBe('assembly');
  });
  it('bloqueios para enviar à aprovação', () => {
    const o = { origin: 'corrective' as const, estimatedCents: 500_000, quoteCount: 2, hasSelectedQuote: false };
    expect(submitBlockers(o, S)).toHaveLength(2);
    expect(submitBlockers({ ...o, quoteCount: 3, hasSelectedQuote: true }, S)).toEqual([]);
    expect(submitBlockers({ ...o, estimatedCents: 150_000, quoteCount: 0 }, S)).toEqual([]);
    expect(submitBlockers({ ...o, estimatedCents: null }, S)).toHaveLength(1);
    expect(submitBlockers({ ...o, origin: 'preventive', estimatedCents: null }, S)).toEqual([]);
  });
  it('só síndico, subsíndico e administrador aprovam', () => {
    expect(canApproveWorkOrder(['syndic'])).toBe(true);
    expect(canApproveWorkOrder(['manager'])).toBe(false);
    expect(canApproveWorkOrder(['concierge', 'council'])).toBe(false);
  });
  it('configuração coerente', () => {
    const ok = { quoteThresholdCents: 200_000, minQuotes: 3, councilThresholdCents: 1_000_000, assemblyCeilingCents: null };
    expect(maintenanceSettingsSchema.safeParse(ok).success).toBe(true);
    expect(maintenanceSettingsSchema.safeParse({ ...ok, councilThresholdCents: 100_000 }).success).toBe(false);
    expect(maintenanceSettingsSchema.safeParse({ ...ok, assemblyCeilingCents: 900_000 }).success).toBe(false);
  });
});

describe('máquina de estados da OS', () => {
  it('fluxo feliz e recusa', () => {
    const path = ['draft', 'quoting', 'awaiting_approval', 'approved', 'scheduled', 'in_progress', 'completed', 'accepted'] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!), `${path[i]}→${path[i + 1]}`).toBe(true);
    expect(canTransition('completed', 'rejected')).toBe(true);
    expect(canTransition('rejected', 'in_progress')).toBe(true);
    expect(canTransition('in_progress', 'on_hold')).toBe(true);
    expect(canTransition('on_hold', 'in_progress')).toBe(true);
  });
  it('não pula etapas e os finais são finais', () => {
    expect(canTransition('draft', 'approved')).toBe(false);
    expect(canTransition('awaiting_approval', 'in_progress')).toBe(false);
    expect(canTransition('approved', 'completed')).toBe(false);
    expect(WO_TRANSITIONS.accepted).toEqual([]);
    expect(WO_TRANSITIONS.cancelled).toEqual([]);
  });
  it('todo estado não final pode ser cancelado', () => {
    for (const s of WO_STATUSES) if (!['accepted', 'cancelled'].includes(s)) expect(canTransition(s, 'cancelled'), s).toBe(true);
  });
});

describe('fornecedor e garantia', () => {
  it('valida CNPJ e CPF conforme o tipo', () => {
    const base = { name: 'Elevadores Alfa', specialties: [] };
    expect(supplierInputSchema.safeParse({ ...base, kind: 'company', document: '11.222.333/0001-81' }).success).toBe(true);
    expect(supplierInputSchema.safeParse({ ...base, kind: 'company', document: '11.222.333/0001-82' }).success).toBe(false);
    expect(supplierInputSchema.safeParse({ ...base, kind: 'individual', document: '111.444.777-35' }).success).toBe(true);
    expect(supplierInputSchema.safeParse({ ...base, kind: 'individual', document: '111.444.777-36' }).success).toBe(false);
  });
  it('garantia a partir da conclusão', () => {
    expect(warrantyUntil('2026-12-01', 90)).toBe('2027-03-01');
  });
});

describe('histórico da OS em português', () => {
  it('traduz mudança de situação, atribuição e observação', () => {
    expect(describeWorkOrderEvent({ kind: 'status_changed', to: 'scheduled' })).toBe('Situação: Agendada');
    expect(describeWorkOrderEvent({ kind: 'assigned' })).toBe('Atribuída ao responsável');
    expect(describeWorkOrderEvent({ kind: 'comment', note: 'Peça encomendada' })).toBe('Observação: Peça encomendada');
  });
  it('nunca mostra o código interno', () => {
    expect(describeWorkOrderEvent({ kind: 'algo_novo' })).toBe('Atualização');
  });
});
