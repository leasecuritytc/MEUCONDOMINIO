import { z } from 'zod';

/**
 * Ocorrências, reclamações e sugestões (M04, sprint S6).
 * Regra central: o reclamante nunca aparece para o reclamado. Cada papel recebe uma projeção própria
 * e a do reclamado é montada campo a campo (`projectRespondent`), com teste que falha se algo vazar.
 */

export const TICKET_TYPES = ['incident', 'complaint_general', 'complaint_neighbor', 'suggestion', 'request'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];
export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  incident: 'Ocorrência',
  complaint_general: 'Reclamação sobre o condomínio',
  complaint_neighbor: 'Reclamação contra uma unidade',
  suggestion: 'Sugestão',
  request: 'Solicitação',
};
export const TICKET_TYPE_HINTS: Record<TicketType, string> = {
  incident: 'Lâmpada queimada, vazamento, portão travado',
  complaint_general: 'Limpeza, atendimento da portaria',
  complaint_neighbor: 'Barulho, vaga ocupada, animais. Só a administração vê quem reclamou.',
  suggestion: 'Melhorias, compras, eventos',
  request: '2ª via de chave, mudança, autorização de obra',
};

export const TICKET_CATEGORIES: Record<TicketType, readonly string[]> = {
  incident: ['Elétrica', 'Hidráulica', 'Elevador', 'Portaria e acesso', 'Áreas comuns', 'Segurança', 'Outra'],
  complaint_general: ['Limpeza', 'Portaria', 'Manutenção', 'Cobrança', 'Outra'],
  complaint_neighbor: ['Barulho', 'Vaga ocupada', 'Animais', 'Lixo', 'Obra fora de horário', 'Outra'],
  suggestion: ['Melhoria', 'Compra', 'Evento', 'Outra'],
  request: ['2ª via de chave', 'Mudança', 'Autorização de obra', 'Outra'],
};

export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = { low: 'Baixa', medium: 'Média', high: 'Alta', critical: 'Crítica' };
/** Prazo de resposta por prioridade, em horas (PRD M04.1). */
export const SLA_HOURS: Record<TicketPriority, number> = { low: 168, medium: 72, high: 24, critical: 4 };

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting_reporter', 'waiting_respondent', 'resolved', 'closed', 'dismissed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Aguardando triagem',
  in_progress: 'Em andamento',
  waiting_reporter: 'Aguardando o autor',
  waiting_respondent: 'Aguardando a unidade',
  resolved: 'Resolvido',
  closed: 'Encerrado',
  dismissed: 'Arquivado',
};
export const FINISHED_STATUSES: readonly TicketStatus[] = ['resolved', 'closed', 'dismissed'];
/** Estados que a gestão pode escolher à mão (resolvido tem ação própria). */
export const MANUAL_STATUSES = ['in_progress', 'waiting_reporter', 'waiting_respondent', 'resolved', 'closed'] as const;

export const SANCTION_LEVELS = ['informal_notice', 'formal_warning', 'fine'] as const;
export type SanctionLevel = (typeof SANCTION_LEVELS)[number];
export const SANCTION_LEVEL_LABELS: Record<SanctionLevel, string> = { informal_notice: 'Aviso amigável', formal_warning: 'Advertência formal', fine: 'Multa' };
export const DEFENSE_BUSINESS_DAYS = 5;
export const DAILY_TICKET_LIMIT = 10;
export const REOPEN_WINDOW_DAYS = 7;
export const RECURRENCE_MONTHS = 12;

export const MESSAGE_AUDIENCES = ['reporter', 'respondent', 'internal'] as const;
export type MessageAudience = (typeof MESSAGE_AUDIENCES)[number];
export const MESSAGE_AUDIENCE_LABELS: Record<MessageAudience, string> = { reporter: 'o autor', respondent: 'a unidade reclamada', internal: 'nota interna (só a gestão)' };

/** Quem supervisiona reclamações entre vizinhos: o síndico e quem ele delega na gestão. A portaria não. */
export const SUPERVISOR_ROLES = ['platform_admin', 'reseller_admin', 'org_admin', 'syndic', 'sub_syndic', 'manager'] as const;
export const canSupervise = (roles: readonly string[]) => roles.some((r) => (SUPERVISOR_ROLES as readonly string[]).includes(r));

// ---------- Regras puras ----------

export const slaDueAt = (from: Date, priority: TicketPriority): Date => new Date(from.getTime() + SLA_HOURS[priority] * 3_600_000);

export type SlaState = 'on_time' | 'due_soon' | 'overdue' | 'done';
/** Verde no prazo, amarelo quando restam 20% ou menos do prazo, vermelho vencido. */
export function slaState(t: { status: TicketStatus; slaDueAt: Date; createdAt: Date; priority: TicketPriority }, now = new Date()): SlaState {
  if (FINISHED_STATUSES.includes(t.status)) return 'done';
  const left = t.slaDueAt.getTime() - now.getTime();
  if (left <= 0) return 'overdue';
  return left <= SLA_HOURS[t.priority] * 3_600_000 * 0.2 ? 'due_soon' : 'on_time';
}
export const SLA_STATE_LABELS: Record<SlaState, string> = { on_time: 'No prazo', due_soon: 'Vencendo', overdue: 'Vencido', done: 'Concluído' };

/** Prazo de defesa: N dias úteis (sábado e domingo não contam; feriados ficam para o calendário do condomínio). */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left -= 1;
  }
  return d;
}

/** Reabrir só até 7 dias depois de resolvido. */
export const canReopen = (resolvedAt: Date | null, now = new Date()) => resolvedAt !== null && now.getTime() - resolvedAt.getTime() <= REOPEN_WINDOW_DAYS * 86_400_000;

/** A unidade reclamada não pode ser a do autor. */
export const isOwnUnit = (respondentUnitId: string, myUnitIds: readonly string[]) => myUnitIds.includes(respondentUnitId);

// ---------- Entrada ----------

export const ticketInputSchema = z
  .object({
    type: z.enum(TICKET_TYPES),
    category: z.string().trim().min(2, 'Escolha uma categoria').max(40),
    title: z.string().trim().min(5, 'Mínimo de 5 caracteres').max(120, 'Máximo de 120 caracteres'),
    description: z.string().trim().min(10, 'Conte um pouco mais (mínimo de 10 caracteres)').max(4000, 'Máximo de 4.000 caracteres'),
    respondentUnitId: z.string().uuid().nullish(),
    occurredAt: z.string().datetime({ offset: true }).nullish(),
    anonymous: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (!TICKET_CATEGORIES[v.type].includes(v.category)) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Escolha uma categoria da lista' });
    if (v.type === 'complaint_neighbor' && !v.respondentUnitId) ctx.addIssue({ code: 'custom', path: ['respondentUnitId'], message: 'Escolha a unidade reclamada' });
    if (v.type !== 'complaint_neighbor' && v.respondentUnitId) ctx.addIssue({ code: 'custom', path: ['respondentUnitId'], message: 'Só reclamação contra unidade tem unidade reclamada' });
    if (v.anonymous && v.type !== 'suggestion') ctx.addIssue({ code: 'custom', path: ['anonymous'], message: 'Só sugestão pode ser anônima' });
    if (v.occurredAt && new Date(v.occurredAt).getTime() > Date.now() + 60_000) ctx.addIssue({ code: 'custom', path: ['occurredAt'], message: 'A data do fato não pode ser no futuro' });
    if (v.occurredAt && new Date(v.occurredAt).getTime() < Date.now() - 90 * 86_400_000) ctx.addIssue({ code: 'custom', path: ['occurredAt'], message: 'O fato deve ter ocorrido nos últimos 90 dias' });
  });
export type TicketInput = z.infer<typeof ticketInputSchema>;

export const messageInputSchema = z.object({ body: z.string().trim().min(1, 'Escreva a mensagem').max(4000), audience: z.enum(MESSAGE_AUDIENCES).optional() });
export const triageSchema = z
  .object({
    decision: z.enum(['accept', 'dismiss']),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    reason: z.string().trim().min(10, 'Explique o motivo (mínimo de 10 caracteres)').max(500).optional(),
  })
  .refine((v) => v.decision !== 'dismiss' || Boolean(v.reason), { path: ['reason'], message: 'Explique o motivo do arquivamento (mínimo de 10 caracteres)' });
export const assignSchema = z.object({ userId: z.string().uuid().nullable() });
export const statusChangeSchema = z.object({ status: z.enum(MANUAL_STATUSES), note: z.string().trim().max(500).optional() });
export const ratingSchema = z.object({ rating: z.number().int().min(1, 'Escolha de 1 a 5').max(5, 'Escolha de 1 a 5'), comment: z.string().trim().max(1000).optional() });
export const sanctionInputSchema = z
  .object({
    level: z.enum(SANCTION_LEVELS),
    ruleArticle: z.string().trim().min(3, 'Cite o artigo do regimento').max(200),
    summary: z.string().trim().min(10, 'Descreva o fato sem identificar o autor (mínimo de 10 caracteres)').max(2000),
    fineCents: z.number().int().positive().max(100_000_00).nullish(),
  })
  .refine((v) => (v.level === 'fine') === (v.fineCents != null), { path: ['fineCents'], message: 'Informe o valor da multa (só para multa)' });
export type SanctionInput = z.infer<typeof sanctionInputSchema>;
export const defenseSchema = z.object({ text: z.string().trim().min(10, 'Escreva sua defesa (mínimo de 10 caracteres)').max(4000) });
export const decisionSchema = z.object({ decision: z.enum(['upheld', 'revoked']), note: z.string().trim().max(1000).optional() });

// ---------- Projeções por papel ----------

export interface TicketMessageView {
  id: string;
  side: 'reporter' | 'management' | 'respondent';
  body: string;
  at: string;
  mine: boolean;
}
export interface TicketEventView {
  kind: string;
  label: string;
  at: string;
}

export interface TicketListItem {
  id: string;
  protocol: number;
  type: TicketType;
  category: string;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
  slaState: SlaState;
  slaDueAt: string;
}

/** Visão do autor: sem sanção, sem notas internas, sem mensagens do reclamado. */
export interface TicketReporterView extends TicketListItem {
  description: string;
  respondentUnitLabel: string | null;
  occurredAt: string | null;
  anonymous: boolean;
  messages: TicketMessageView[];
  events: TicketEventView[];
  /** Resultado sem detalhe da sanção. */
  outcome: 'handled_by_management' | 'dismissed' | null;
  dismissalReason: string | null;
  rating: number | null;
  canRate: boolean;
  canReopen: boolean;
}

export interface SanctionView {
  id: string;
  level: SanctionLevel;
  ruleArticle: string;
  summary: string;
  fineCents: number | null;
  defenseDeadline: string;
  defenseText: string | null;
  defenseAt: string | null;
  decision: 'upheld' | 'revoked' | null;
  decisionNote: string | null;
  decidedAt: string | null;
  billingPending: boolean;
  createdAt: string;
}

/** Visão do reclamado: SÓ o que a administração aprovou. Nunca contém dados do autor. */
export interface TicketRespondentView {
  ticketId: string;
  category: string;
  occurredAt: string | null;
  sanction: Pick<SanctionView, 'id' | 'level' | 'ruleArticle' | 'summary' | 'fineCents' | 'defenseDeadline' | 'defenseText' | 'defenseAt' | 'decision' | 'createdAt'>;
  canDefend: boolean;
  messages: TicketMessageView[];
}

export interface TicketManagementView extends TicketReporterView {
  reporterName: string | null;
  reporterUnitLabel: string | null;
  respondentUnitId: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  allMessages: (TicketMessageView & { audience: MessageAudience })[];
  sanctions: SanctionView[];
  recurrence12m: number;
  /** Outras reclamações abertas contra a mesma unidade e categoria (agrupamento). */
  related: { id: string; protocol: number }[];
}

export interface TicketKpis {
  open: number;
  overdue: number;
  dueSoon: number;
  resolved30d: number;
  avgResolutionHours: number | null;
  satisfactionAvg: number | null;
  byType: { type: TicketType; count: number }[];
}

/** Campos que jamais podem existir na visão do reclamado (teste de contrato). */
export const RESPONDENT_FORBIDDEN_KEYS = ['reporter', 'reporterId', 'reporterUserId', 'reporterUnitId', 'reporterName', 'reporterUnitLabel', 'anonymous', 'description', 'title', 'protocol', 'allMessages', 'assignedTo'] as const;

export interface RespondentSource {
  ticketId: string;
  category: string;
  occurredAt: Date | null;
  sanction: {
    id: string;
    level: SanctionLevel;
    ruleArticle: string;
    summary: string;
    fineCents: number | null;
    defenseDeadline: string;
    defenseText: string | null;
    defenseAt: Date | null;
    decision: 'upheld' | 'revoked' | null;
    createdAt: Date;
  };
  messages: TicketMessageView[];
  today: string;
}

/**
 * Monta a visão do reclamado campo a campo. Mesmo que a fonte traga dados do autor, nada além da lista abaixo sai.
 */
export function projectRespondent(src: RespondentSource): TicketRespondentView {
  const s = src.sanction;
  return {
    ticketId: src.ticketId,
    category: src.category,
    occurredAt: src.occurredAt ? src.occurredAt.toISOString() : null,
    sanction: {
      id: s.id,
      level: s.level,
      ruleArticle: s.ruleArticle,
      summary: s.summary,
      fineCents: s.fineCents,
      defenseDeadline: s.defenseDeadline,
      defenseText: s.defenseText,
      defenseAt: s.defenseAt ? s.defenseAt.toISOString() : null,
      decision: s.decision,
      createdAt: s.createdAt.toISOString(),
    },
    canDefend: s.defenseAt === null && s.decision === null && src.today <= s.defenseDeadline,
    messages: src.messages.map((m) => ({ id: m.id, side: m.side, body: m.body, at: m.at, mine: m.mine })),
  };
}

export interface TicketManageListItem extends TicketListItem {
  respondentUnitLabel: string | null;
  assignedName: string | null;
}

/** O servidor decide a projeção pelo papel de quem pede; o cliente só desenha. */
export type TicketDetailResponse =
  | { role: 'reporter'; view: TicketReporterView }
  | { role: 'management'; view: TicketManagementView }
  | { role: 'respondent'; view: TicketRespondentView };

export const EVENT_LABELS: Record<string, string> = {
  created: 'Chamado aberto',
  accepted: 'Em análise pela administração',
  dismissed: 'Arquivado pela administração',
  handling: 'Em tratativa pela administração',
  assigned: 'Responsável definido',
  resolved: 'Marcado como resolvido',
  closed: 'Encerrado',
  reopened: 'Reaberto',
  rated: 'Avaliação registrada',
  sanction_issued: 'Sanção aplicada',
  defense_submitted: 'Defesa apresentada',
  sanction_decided: 'Sanção decidida',
};
export const eventLabel = (kind: string, toStatus?: string | null) =>
  kind === 'status_changed' && toStatus ? `Situação: ${TICKET_STATUS_LABELS[toStatus as TicketStatus] ?? toStatus}` : (EVENT_LABELS[kind] ?? kind);

/** Unidade escolhida numa reclamação: só o rótulo, sem moradores. */
export interface UnitOption {
  id: string;
  label: string;
}
