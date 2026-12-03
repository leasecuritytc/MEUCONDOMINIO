import { describe, expect, it } from 'vitest';
import {
  RESPONDENT_FORBIDDEN_KEYS,
  addBusinessDays,
  canReopen,
  canSupervise,
  isOwnUnit,
  projectRespondent,
  sanctionInputSchema,
  slaDueAt,
  slaState,
  ticketInputSchema,
  triageSchema,
} from './tickets.js';

const unit = '9b0a7b0e-6f4e-4b53-8c5e-5f1f3f1f3f1f';
const base = { type: 'complaint_neighbor', category: 'Barulho', title: 'Música alta à noite', description: 'Som alto todos os dias depois das 23h.', respondentUnitId: unit };

describe('chamado: validação', () => {
  it('reclamação contra unidade exige a unidade; outros tipos não aceitam', () => {
    expect(ticketInputSchema.safeParse(base).success).toBe(true);
    expect(ticketInputSchema.safeParse({ ...base, respondentUnitId: null }).success).toBe(false);
    expect(ticketInputSchema.safeParse({ ...base, type: 'incident', category: 'Elétrica' }).success).toBe(false);
  });
  it('categoria precisa ser do tipo', () => {
    expect(ticketInputSchema.safeParse({ ...base, category: 'Elétrica' }).success).toBe(false);
  });
  it('só sugestão é anônima', () => {
    expect(ticketInputSchema.safeParse({ type: 'suggestion', category: 'Evento', title: 'Festa junina', description: 'Fazer uma festa junina no salão.', anonymous: true }).success).toBe(true);
    expect(ticketInputSchema.safeParse({ ...base, anonymous: true }).success).toBe(false);
  });
  it('data do fato: não no futuro e até 90 dias atrás', () => {
    expect(ticketInputSchema.safeParse({ ...base, occurredAt: new Date(Date.now() + 86_400_000).toISOString() }).success).toBe(false);
    expect(ticketInputSchema.safeParse({ ...base, occurredAt: new Date(Date.now() - 100 * 86_400_000).toISOString() }).success).toBe(false);
    expect(ticketInputSchema.safeParse({ ...base, occurredAt: new Date(Date.now() - 3600_000).toISOString() }).success).toBe(true);
  });
  it('não reclama da própria unidade', () => {
    expect(isOwnUnit(unit, [unit])).toBe(true);
    expect(isOwnUnit(unit, ['x'])).toBe(false);
  });
  it('arquivar exige motivo', () => {
    expect(triageSchema.safeParse({ decision: 'dismiss' }).success).toBe(false);
    expect(triageSchema.safeParse({ decision: 'dismiss', reason: 'Não procede, sem evidências.' }).success).toBe(true);
    expect(triageSchema.safeParse({ decision: 'accept', priority: 'high' }).success).toBe(true);
  });
  it('multa exige valor; os outros níveis não', () => {
    const b = { ruleArticle: 'Art. 12 do regimento', summary: 'Barulho após as 22h, reincidente.' };
    expect(sanctionInputSchema.safeParse({ ...b, level: 'fine' }).success).toBe(false);
    expect(sanctionInputSchema.safeParse({ ...b, level: 'fine', fineCents: 25000 }).success).toBe(true);
    expect(sanctionInputSchema.safeParse({ ...b, level: 'formal_warning', fineCents: 25000 }).success).toBe(false);
    expect(sanctionInputSchema.safeParse({ ...b, level: 'fine', fineCents: 10.5 }).success).toBe(false);
  });
});

describe('SLA e prazos', () => {
  const created = new Date('2026-12-01T12:00:00Z');
  it('prazo por prioridade', () => {
    expect(slaDueAt(created, 'critical').toISOString()).toBe('2026-12-01T16:00:00.000Z');
    expect(slaDueAt(created, 'high').toISOString()).toBe('2026-12-02T12:00:00.000Z');
    expect(slaDueAt(created, 'medium').toISOString()).toBe('2026-12-04T12:00:00.000Z');
    expect(slaDueAt(created, 'low').toISOString()).toBe('2026-12-08T12:00:00.000Z');
  });
  it('verde, amarelo, vermelho e concluído', () => {
    const t = { status: 'in_progress' as const, createdAt: created, priority: 'high' as const, slaDueAt: slaDueAt(created, 'high') };
    expect(slaState(t, new Date('2026-12-01T13:00:00Z'))).toBe('on_time');
    expect(slaState(t, new Date('2026-12-02T08:00:00Z'))).toBe('due_soon'); // restam 4h de 24h
    expect(slaState(t, new Date('2026-12-02T12:00:01Z'))).toBe('overdue');
    expect(slaState({ ...t, status: 'resolved' }, new Date('2027-01-01T00:00:00Z'))).toBe('done');
  });
  it('5 dias úteis pulam o fim de semana', () => {
    expect(addBusinessDays(new Date('2026-12-01T10:00:00Z'), 5).toISOString().slice(0, 10)).toBe('2026-12-08'); // terça → terça
    expect(addBusinessDays(new Date('2026-12-04T10:00:00Z'), 1).toISOString().slice(0, 10)).toBe('2026-12-07'); // sexta → segunda
  });
  it('reabrir só em 7 dias', () => {
    const now = new Date('2026-12-10T00:00:00Z');
    expect(canReopen(new Date('2026-12-04T00:00:00Z'), now)).toBe(true);
    expect(canReopen(new Date('2026-12-02T00:00:00Z'), now)).toBe(false);
    expect(canReopen(null, now)).toBe(false);
  });
});

describe('sigilo do reclamante', () => {
  it('a portaria não supervisiona; o síndico e a gestão sim', () => {
    expect(canSupervise(['concierge'])).toBe(false);
    expect(canSupervise(['council'])).toBe(false);
    expect(canSupervise(['syndic'])).toBe(true);
    expect(canSupervise(['manager'])).toBe(true);
  });

  it('a visão do reclamado não carrega nada do autor, mesmo com a fonte contaminada', () => {
    const tainted = {
      ticketId: 't1',
      category: 'Barulho',
      occurredAt: new Date('2026-11-30T23:00:00Z'),
      sanction: { id: 's1', level: 'formal_warning', ruleArticle: 'Art. 12', summary: 'Barulho após as 22h.', fineCents: null, defenseDeadline: '2026-12-08', defenseText: null, defenseAt: null, decision: null, createdAt: new Date('2026-12-01T10:00:00Z') },
      messages: [{ id: 'm1', side: 'management', body: 'Apresente sua defesa.', at: '2026-12-01T10:00:00Z', mine: false }],
      today: '2026-12-02',
      // campos que NUNCA podem sair:
      reporterUserId: 'u-secreto',
      reporterUnitId: 'unidade-secreta',
      reporterName: 'Maria Autora',
      description: 'texto original do autor',
      title: 'título original',
    };
    const view = projectRespondent(tainted as never);
    const json = JSON.stringify(view);
    for (const k of RESPONDENT_FORBIDDEN_KEYS) expect(Object.keys(view)).not.toContain(k);
    for (const secret of ['u-secreto', 'unidade-secreta', 'Maria Autora', 'texto original do autor', 'título original']) expect(json).not.toContain(secret);
    expect(view.canDefend).toBe(true);
  });

  it('defesa fecha com o prazo, com a resposta ou com a decisão', () => {
    const src = (over: object) => ({ ticketId: 't', category: 'c', occurredAt: null, messages: [], today: '2026-12-09', sanction: { id: 's', level: 'informal_notice' as const, ruleArticle: 'Art. 1', summary: 'Resumo do fato.', fineCents: null, defenseDeadline: '2026-12-08', defenseText: null, defenseAt: null, decision: null, createdAt: new Date(), ...over } });
    expect(projectRespondent(src({})).canDefend).toBe(false); // prazo vencido
    expect(projectRespondent({ ...src({}), today: '2026-12-08' }).canDefend).toBe(true);
    expect(projectRespondent({ ...src({ defenseAt: new Date(), defenseText: 'Minha defesa aqui' }), today: '2026-12-02' }).canDefend).toBe(false);
    expect(projectRespondent({ ...src({ decision: 'upheld' }), today: '2026-12-02' }).canDefend).toBe(false);
  });
});
