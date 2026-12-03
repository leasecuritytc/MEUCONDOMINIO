import { describe, expect, it } from 'vitest';
import { endOfBusinessDay, incidentCloseBlockers, incidentDeadline, incidentAssessSchema, incidentInputSchema, renderAnpdReport, suggestRisk, type IncidentView } from './incidents';

describe('prazo de 3 dias úteis', () => {
  it('quarta às 10h → segunda 23:59 (Brasília)', () => {
    expect(incidentDeadline('2026-12-02T13:00:00Z')).toBe('2026-12-08T02:59:59.000Z'); // 02/12/2026 é quarta
  });
  it('sexta → quarta seguinte (fim de semana não conta)', () => {
    expect(endOfBusinessDay('2026-12-04T15:00:00Z', 3)).toBe('2026-12-10T02:59:59.000Z');
  });
  it('sábado conta a partir de segunda', () => {
    expect(endOfBusinessDay('2026-12-05T15:00:00Z', 1)).toBe('2026-12-08T02:59:59.000Z');
  });
  it('usa a data de Brasília: 01h UTC de quinta ainda é quarta no Brasil', () => {
    expect(endOfBusinessDay('2026-12-03T01:00:00Z', 1)).toBe('2026-12-04T02:59:59.000Z');
  });
});

describe('sugestão de risco', () => {
  it('credenciais vazadas = relevante e alto', () => {
    const r = suggestRisk({ nature: ['confidentiality'], dataCategories: ['credentials'], affectedCount: 3, subjects: ['residents'] });
    expect(r).toMatchObject({ relevant: true, level: 'high' });
  });
  it('só nome e telefone de poucos = não relevante', () => {
    expect(suggestRisk({ nature: ['confidentiality'], dataCategories: ['identification', 'contact'], affectedCount: 5, subjects: ['residents'] })).toMatchObject({ relevant: false, level: 'medium' });
  });
  it('menores de idade são relevantes', () => {
    expect(suggestRisk({ nature: ['confidentiality'], dataCategories: ['identification'], affectedCount: 1, subjects: ['minors'] }).relevant).toBe(true);
  });
  it('só indisponibilidade de dados simples = baixo', () => {
    expect(suggestRisk({ nature: ['availability'], dataCategories: ['contact'], affectedCount: 10, subjects: ['residents'] })).toMatchObject({ relevant: false, level: 'low' });
  });
});

describe('validação', () => {
  const base = { title: 'Planilha enviada ao grupo errado', description: 'Planilha de inadimplência foi enviada a todos.', awareAt: '2026-12-01T12:00:00Z', nature: ['confidentiality'], dataCategories: ['financial'], subjects: ['residents'], containment: 'Mensagem apagada e grupo avisado.' };
  it('aceita o mínimo', () => expect(incidentInputSchema.safeParse(base).success).toBe(true));
  it('recusa ocorrência depois da ciência', () => expect(incidentInputSchema.safeParse({ ...base, occurredAt: '2026-12-02T12:00:00Z' }).success).toBe(false));
  it('recusa ciência no futuro', () => expect(incidentInputSchema.safeParse({ ...base, awareAt: '2999-01-01T00:00:00Z' }).success).toBe(false));
  it('recusa categoria repetida', () => expect(incidentInputSchema.safeParse({ ...base, nature: ['integrity', 'integrity'] }).success).toBe(false));
  it('risco relevante exige o encarregado', () => {
    expect(incidentAssessSchema.safeParse({ riskLevel: 'high', relevantRisk: true, justification: 'Dados financeiros de todos os moradores.' }).success).toBe(false);
    expect(incidentAssessSchema.safeParse({ riskLevel: 'low', relevantRisk: false, justification: 'Apenas nomes, mensagem apagada em minutos.' }).success).toBe(true);
  });
});

describe('encerramento e relatório', () => {
  const ok = { status: 'assessed' as const, relevantRisk: true, anpdReportedAt: null, subjectsNotifiedAt: null };
  it('relevante exige ANPD e titulares', () => expect(incidentCloseBlockers(ok)).toHaveLength(2));
  it('não relevante encerra após avaliar', () => expect(incidentCloseBlockers({ ...ok, relevantRisk: false })).toEqual([]));
  it('aberto não encerra', () => expect(incidentCloseBlockers({ ...ok, status: 'open' })).toHaveLength(3));
  it('o relatório traz controlador, prazo e protocolo', () => {
    const v = { number: 3, title: 'T', description: 'D', occurredAt: null, awareAt: '2026-12-02T13:00:00Z', nature: ['confidentiality'], dataCategories: ['financial'], subjects: ['residents'], affectedCount: 12, cause: null, consequences: null, containment: 'Contido.', deadlineAt: '2026-12-05T02:59:59Z', riskLevel: 'high', justification: 'x', dpoName: 'Ana', dpoContact: 'a@b.c', anpdProtocol: 'ANPD-1', anpdReportedAt: '2026-12-03T13:00:00Z', anpdDelayReason: null, subjectsNotifiedAt: null, subjectsNotifiedVia: null } as unknown as IncidentView;
    const t = renderAnpdReport(v, { legalName: 'Edifício X', cnpj: '12345678000190' });
    expect(t).toContain('12.345.678/0001-90');
    expect(t).toContain('ANPD-1');
    expect(t).toContain('Ainda não realizada');
  });
});
