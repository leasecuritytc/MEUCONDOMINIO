import { describe, expect, it } from 'vitest';
import { fieldDay, formatDuration, visitMoment, type AssignedWorkOrder } from './maintenance';

const wo = (id: string, o: Partial<AssignedWorkOrder> = {}): AssignedWorkOrder => ({ id, protocol: 1, title: id, description: null, priority: 'normal', status: 'scheduled', assetName: null, scheduledFor: null, checklist: [], notes: [], visits: [], onSite: false, ...o });
const NOW = '2026-12-02T15:00:00Z'; // 12:00 em Brasília

describe('agenda do dia', () => {
  it('separa no local, em andamento, hoje, atrasadas, próximas, aguardando e concluídas', () => {
    const d = fieldDay([
      wo('local', { onSite: true, status: 'in_progress' }),
      wo('andamento', { status: 'in_progress' }),
      wo('pausada', { status: 'on_hold' }),
      wo('hoje', { scheduledFor: '2026-12-02T20:00:00Z' }),
      wo('atrasada', { scheduledFor: '2026-12-01T12:00:00Z' }),
      wo('amanha', { scheduledFor: '2026-12-03T12:00:00Z' }),
      wo('semdata', { status: 'approved' }),
      wo('pronta', { status: 'completed', scheduledFor: '2026-12-02T12:00:00Z' }),
    ], NOW);
    expect(d.onSite.map((w) => w.id)).toEqual(['local']);
    expect(d.inProgress.map((w) => w.id)).toEqual(['andamento', 'pausada']);
    expect(d.today.map((w) => w.id)).toEqual(['hoje']);
    expect(d.late.map((w) => w.id)).toEqual(['atrasada']);
    expect(d.upcoming.map((w) => w.id)).toEqual(['amanha']);
    expect(d.waiting.map((w) => w.id)).toEqual(['semdata']);
    expect(d.done.map((w) => w.id)).toEqual(['pronta']);
  });
  it('usa o dia de Brasília: 01h UTC de amanhã ainda é hoje', () => {
    expect(fieldDay([wo('a', { scheduledFor: '2026-12-03T01:00:00Z' })], NOW).today).toHaveLength(1);
  });
});

describe('horário da visita', () => {
  const now = Date.parse(NOW);
  it('sem horário usa agora', () => expect(visitMoment(undefined, now)).toEqual({ ok: true, iso: NOW.replace('Z', '.000Z') }));
  it('aceita um horário de 2 horas atrás (feito sem sinal)', () => expect(visitMoment('2026-12-02T13:00:00Z', now).ok).toBe(true));
  it('recusa futuro e mais de 72 h', () => {
    expect(visitMoment('2026-12-02T16:00:00Z', now).ok).toBe(false);
    expect(visitMoment('2026-11-29T14:00:00Z', now).ok).toBe(false);
  });
  it('duração legível', () => {
    expect(formatDuration(80 * 60_000)).toBe('1 h 20 min');
    expect(formatDuration(5 * 60_000)).toBe('5 min');
  });
});

import { applyFieldAction } from './maintenance';
describe('efeito local das ações offline', () => {
  const base = wo('x', { checklist: [{ text: 'Ligar', done: false }] });
  it('iniciar, chegar, marcar checklist, observar, sair e concluir', () => {
    let w = applyFieldAction(base, 'start');
    expect(w.status).toBe('in_progress');
    w = applyFieldAction(w, 'arrive', {}, '2026-12-02T13:00:00Z');
    expect(w.onSite).toBe(true);
    w = applyFieldAction(w, 'checklist', { items: [{ text: 'Ligar', done: true }] });
    expect(w.checklist[0]!.done).toBe(true);
    w = applyFieldAction(w, 'notes', { note: 'Motor trocado' });
    expect(w.notes[0]!.text).toBe('Motor trocado');
    w = applyFieldAction(w, 'leave', {}, '2026-12-02T14:20:00Z');
    expect(w.onSite).toBe(false);
    expect(w.visits[0]!.leftAt).toBe('2026-12-02T14:20:00Z');
    w = applyFieldAction(w, 'complete');
    expect(w.status).toBe('completed');
  });
  it('chegar duas vezes não duplica a visita; concluir fecha a visita aberta', () => {
    const a = applyFieldAction(applyFieldAction(base, 'arrive'), 'arrive');
    expect(a.visits).toHaveLength(1);
    expect(applyFieldAction(a, 'complete').visits[0]!.leftAt).not.toBeNull();
  });
  it('não altera o original', () => {
    applyFieldAction(base, 'start');
    expect(base.status).toBe('scheduled');
  });
});
