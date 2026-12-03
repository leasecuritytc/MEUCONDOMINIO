import { z } from 'zod';
import { daysBetween } from './finance.js';
import { isValidCNPJ, isValidCPF } from './validators.js';
import { TICKET_PRIORITIES } from './tickets.js';
import type { Role } from './domain.js';

/**
 * Manutenção (M06, sprint S8). Regras puras: recorrência, status de documento, níveis de aprovação por valor
 * e máquina de estados da OS. As periodicidades dos modelos são sugestões: o responsável técnico e a lei local valem mais.
 */

export const ASSET_CATEGORIES = ['elevator', 'pump', 'gate', 'generator', 'spda', 'extinguisher', 'water_tank', 'cctv', 'access_control', 'intercom', 'pool', 'other'] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  elevator: 'Elevador', pump: 'Bomba', gate: 'Portão', generator: 'Gerador', spda: 'Para-raios (SPDA)', extinguisher: 'Extintores', water_tank: 'Caixa d’água',
  cctv: 'CFTV', access_control: 'Controle de acesso', intercom: 'Interfonia', pool: 'Piscina', other: 'Outro',
};

export const WO_ORIGINS = ['preventive', 'corrective', 'improvement'] as const;
export type WorkOrderOrigin = (typeof WO_ORIGINS)[number];
export const WO_ORIGIN_LABELS: Record<WorkOrderOrigin, string> = { preventive: 'Preventiva', corrective: 'Corretiva', improvement: 'Melhoria' };

export const WO_STATUSES = ['draft', 'quoting', 'awaiting_approval', 'approved', 'scheduled', 'in_progress', 'on_hold', 'completed', 'accepted', 'rejected', 'cancelled'] as const;
export type WorkOrderStatus = (typeof WO_STATUSES)[number];
export const WO_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  draft: 'Rascunho', quoting: 'Em cotação', awaiting_approval: 'Aguardando aprovação', approved: 'Aprovada', scheduled: 'Agendada', in_progress: 'Em execução',
  on_hold: 'Em espera', completed: 'Concluída', accepted: 'Aceita', rejected: 'Recusada', cancelled: 'Cancelada',
};
export const WO_FINAL: readonly WorkOrderStatus[] = ['accepted', 'cancelled'];

/** Máquina de estados da OS. `rejected` volta a `in_progress`; qualquer estado não final pode ser cancelado com motivo. */
export const WO_TRANSITIONS: Readonly<Record<WorkOrderStatus, readonly WorkOrderStatus[]>> = {
  draft: ['quoting', 'awaiting_approval', 'cancelled'],
  quoting: ['awaiting_approval', 'cancelled'],
  awaiting_approval: ['approved', 'quoting', 'cancelled'],
  approved: ['scheduled', 'cancelled'],
  scheduled: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['in_progress', 'cancelled'],
  completed: ['accepted', 'rejected', 'cancelled'],
  rejected: ['in_progress', 'cancelled'],
  accepted: [],
  cancelled: [],
};
export const canTransition = (from: WorkOrderStatus, to: WorkOrderStatus) => WO_TRANSITIONS[from].includes(to);

// ---------- Recorrência ----------

export const INTERVAL_UNITS = ['week', 'month', 'year'] as const;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];
export const INTERVAL_LABELS: Record<IntervalUnit, [string, string]> = { week: ['semana', 'semanas'], month: ['mês', 'meses'], year: ['ano', 'anos'] };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);

/** Soma um intervalo a uma data AAAA-MM-DD. Em meses/anos, 31/01 + 1 mês = 28/02 (ou 29): nunca estoura para o mês seguinte. */
export function addInterval(date: string, unit: IntervalUnit, count: number): string {
  const d = parse(date);
  if (unit === 'week') return iso(new Date(d.getTime() + count * 7 * 86_400_000));
  const months = unit === 'year' ? count * 12 : count;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))));
}

/**
 * Próximos vencimentos a partir de `from` (inclusive). Cada um é calculado a partir de `from`, e não do anterior,
 * para a âncora do dia não "derivar" (31/01 → 28/02 → 28/03 seria errado: o certo é 31/03).
 */
export function nextOccurrences(from: string, unit: IntervalUnit, count: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => (i === 0 ? from : addInterval(from, unit, count * i)));
}

/** Vencimentos cujo prazo de antecedência já chegou (a OS preventiva deve existir). Para no primeiro ainda não devido. */
export function dueOccurrences(nextDue: string, unit: IntervalUnit, count: number, leadDays: number, today: string, limit = 12): string[] {
  const out: string[] = [];
  for (let i = 0; i < limit; i++) {
    const due = i === 0 ? nextDue : addInterval(nextDue, unit, count * i);
    if (daysBetween(today, due) > leadDays) break;
    out.push(due);
  }
  return out;
}

// ---------- Documentos de conformidade ----------

export const DOCUMENT_KINDS = ['avcb', 'spda', 'art', 'water_tank', 'elevator_contract', 'insurance', 'cnpj', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  avcb: 'AVCB (Corpo de Bombeiros)', spda: 'Laudo do SPDA', art: 'ART/RRT', water_tank: 'Limpeza da caixa d’água', elevator_contract: 'Contrato do elevador', insurance: 'Seguro', cnpj: 'Situação do CNPJ', other: 'Outro',
};
export type DocumentStatus = 'valid' | 'expiring' | 'expired';
export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = { valid: 'Em dia', expiring: 'Vencendo', expired: 'Vencido' };
export const ALERT_DAYS = [60, 30, 7] as const;

/** Em dia (>60 dias), vencendo (até 60 dias, inclusive o dia do vencimento) ou vencido. `band` é a faixa de alerta já atingida (60, 30, 7 ou 0 se vencido). */
export function documentStatus(expiresAt: string, today: string): { status: DocumentStatus; daysLeft: number; band: number | null } {
  const daysLeft = daysBetween(today, expiresAt);
  if (daysLeft < 0) return { status: 'expired', daysLeft, band: 0 };
  const band = ALERT_DAYS.filter((d) => daysLeft <= d).pop() ?? null;
  return { status: band === null ? 'valid' : 'expiring', daysLeft, band };
}

// ---------- Aprovação por valor ----------

export interface MaintenanceSettings {
  quoteThresholdCents: number;
  minQuotes: number;
  councilThresholdCents: number;
  assemblyCeilingCents: number | null;
}
export const DEFAULT_MAINTENANCE_SETTINGS: MaintenanceSettings = { quoteThresholdCents: 200_000, minQuotes: 3, councilThresholdCents: 1_000_000, assemblyCeilingCents: null };

export type ApprovalLevel = 'syndic' | 'council' | 'assembly';
export const APPROVAL_LEVEL_LABELS: Record<ApprovalLevel, string> = { syndic: 'Síndico', council: 'Conselho', assembly: 'Assembleia' };

/**
 * Níveis (limites configuráveis): até o 1º limite, o síndico decide; acima dele exige cotações; acima do 2º, o conselho;
 * acima do teto da convenção, assembleia. Os limites são "acima de", como no PRD: o valor igual ao limite fica no nível de baixo.
 */
export function approvalRequirement(amountCents: number, s: MaintenanceSettings): { level: ApprovalLevel; needsQuotes: boolean; minQuotes: number } {
  const level: ApprovalLevel = s.assemblyCeilingCents !== null && amountCents > s.assemblyCeilingCents ? 'assembly' : amountCents > s.councilThresholdCents ? 'council' : 'syndic';
  const needsQuotes = amountCents > s.quoteThresholdCents;
  return { level, needsQuotes, minQuotes: needsQuotes ? s.minQuotes : 0 };
}

/** Por que a OS ainda não pode ir para aprovação (lista vazia = pode). */
export function submitBlockers(o: { origin: WorkOrderOrigin; estimatedCents: number | null; quoteCount: number; hasSelectedQuote: boolean }, s: MaintenanceSettings): string[] {
  const out: string[] = [];
  if (o.estimatedCents === null) return o.origin === 'preventive' ? [] : ['Informe o valor estimado ou escolha uma cotação'];
  const r = approvalRequirement(o.estimatedCents, s);
  if (r.needsQuotes && o.quoteCount < r.minQuotes) out.push(`Acima de ${(s.quoteThresholdCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} são necessárias ${r.minQuotes} cotações (há ${o.quoteCount})`);
  if (r.needsQuotes && !o.hasSelectedQuote) out.push('Escolha a cotação vencedora');
  return out;
}

/** Só quem responde pelo condomínio aprova; síndico profissional/gerente e porteiro, não. */
export const APPROVER_ROLES: readonly Role[] = ['syndic', 'sub_syndic', 'org_admin'];
export const canApproveWorkOrder = (roles: readonly Role[]) => roles.some((r) => APPROVER_ROLES.includes(r));

export function warrantyUntil(completedOn: string, days: number): string {
  return iso(new Date(parse(completedOn).getTime() + days * 86_400_000));
}

// ---------- Modelos de plano (sugestões; o responsável técnico valida) ----------

export interface PlanTemplate {
  category: AssetCategory;
  title: string;
  unit: IntervalUnit;
  count: number;
  checklist: string[];
}
export const PLAN_TEMPLATES: readonly PlanTemplate[] = [
  { category: 'elevator', title: 'Manutenção mensal do elevador', unit: 'month', count: 1, checklist: ['Casa de máquinas', 'Cabos e freios', 'Portas e botoeiras', 'Iluminação e alarme'] },
  { category: 'water_tank', title: 'Limpeza e desinfecção da caixa d’água', unit: 'month', count: 6, checklist: ['Esvaziar e higienizar', 'Verificar tampa e boia', 'Emitir certificado'] },
  { category: 'extinguisher', title: 'Inspeção e recarga dos extintores', unit: 'year', count: 1, checklist: ['Conferir lacres e validade', 'Recarregar vencidos', 'Atualizar etiquetas'] },
  { category: 'spda', title: 'Inspeção do SPDA (NBR 5419)', unit: 'year', count: 1, checklist: ['Medição de aterramento', 'Captores e descidas', 'Emitir laudo com ART'] },
  { category: 'pump', title: 'Revisão das bombas', unit: 'month', count: 3, checklist: ['Vazamentos e ruído', 'Quadro elétrico', 'Teste de revezamento'] },
  { category: 'gate', title: 'Revisão do portão automático', unit: 'month', count: 3, checklist: ['Motor e trilhos', 'Sensores de segurança', 'Controles e fotocélulas'] },
  { category: 'generator', title: 'Teste e revisão do gerador', unit: 'month', count: 1, checklist: ['Teste em carga', 'Óleo, filtros e bateria', 'Combustível'] },
  { category: 'cctv', title: 'Revisão do CFTV', unit: 'month', count: 3, checklist: ['Câmeras e lentes', 'Gravação e armazenamento', 'Nobreak'] },
  { category: 'pool', title: 'Tratamento e revisão da piscina', unit: 'week', count: 1, checklist: ['Análise da água', 'Filtro e bomba', 'Limpeza'] },
];

// ---------- Entrada ----------

const isoDate = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'Data inválida').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Data inválida');
const money = z.number('Informe o valor').int('Valor em centavos inteiros').positive('O valor deve ser maior que zero').max(1_000_000_000_00, 'Valor alto demais');
const reason = (min = 10) => z.string().trim().min(min, `Explique (mínimo de ${min} caracteres)`).max(300);
const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const checklistItems = z.array(z.string().trim().min(2).max(120)).max(40);

export const assetInputSchema = z.object({
  name: z.string().trim().min(2, 'Mínimo de 2 caracteres').max(120),
  category: z.enum(ASSET_CATEGORIES),
  location: optText(120),
  publicVisible: z.boolean().default(false),
  defaultSupplierId: z.string().uuid().optional().nullable().transform((v) => v || null),
  notes: optText(1000),
});
export type AssetInput = z.infer<typeof assetInputSchema>;

export const planInputSchema = z.object({
  assetId: z.string().uuid('Escolha o ativo'),
  title: z.string().trim().min(3, 'Mínimo de 3 caracteres').max(120),
  intervalUnit: z.enum(INTERVAL_UNITS),
  intervalCount: z.number().int().min(1, 'De 1 a 60').max(60, 'De 1 a 60'),
  leadDays: z.number().int().min(0).max(120).default(15),
  nextDue: isoDate,
  supplierId: z.string().uuid().optional().nullable().transform((v) => v || null),
  checklist: checklistItems.default([]),
});
export type PlanInput = z.infer<typeof planInputSchema>;

export const supplierInputSchema = z
  .object({
    kind: z.enum(['company', 'individual']),
    name: z.string().trim().min(2, 'Mínimo de 2 caracteres').max(120),
    document: z.string().trim().min(11, 'Informe o CNPJ ou CPF'),
    specialties: z.array(z.string().trim().min(2).max(40)).max(10).default([]),
    email: z.string().trim().toLowerCase().email('E-mail inválido').optional().or(z.literal('')).transform((v) => v || null),
    phone: optText(30),
    notes: optText(1000),
  })
  .superRefine((v, ctx) => {
    const ok = v.kind === 'company' ? isValidCNPJ(v.document) : isValidCPF(v.document);
    if (!ok) ctx.addIssue({ code: 'custom', path: ['document'], message: v.kind === 'company' ? 'CNPJ inválido' : 'CPF inválido' });
  });
export type SupplierInput = z.infer<typeof supplierInputSchema>;

export const documentInputSchema = z
  .object({
    kind: z.enum(DOCUMENT_KINDS),
    title: z.string().trim().min(3, 'Mínimo de 3 caracteres').max(120),
    assetId: z.string().uuid().optional().nullable().transform((v) => v || null),
    supplierId: z.string().uuid().optional().nullable().transform((v) => v || null),
    issuedAt: isoDate,
    expiresAt: isoDate,
    notes: optText(500),
  })
  .refine((v) => v.expiresAt > v.issuedAt, { path: ['expiresAt'], message: 'A validade deve ser depois da emissão' });
export type DocumentInput = z.infer<typeof documentInputSchema>;

export const maintenanceSettingsSchema = z
  .object({
    quoteThresholdCents: money,
    minQuotes: z.number().int().min(1).max(10),
    councilThresholdCents: money,
    assemblyCeilingCents: money.nullable(),
  })
  .refine((v) => v.councilThresholdCents >= v.quoteThresholdCents, { path: ['councilThresholdCents'], message: 'Deve ser igual ou maior que o limite das cotações' })
  .refine((v) => v.assemblyCeilingCents === null || v.assemblyCeilingCents >= v.councilThresholdCents, { path: ['assemblyCeilingCents'], message: 'Deve ser igual ou maior que o limite do conselho' });

export const workOrderInputSchema = z.object({
  origin: z.enum(['corrective', 'improvement']),
  title: z.string().trim().min(5, 'Mínimo de 5 caracteres').max(120),
  description: optText(4000),
  priority: z.enum(TICKET_PRIORITIES).default('medium'),
  assetId: z.string().uuid().optional().nullable().transform((v) => v || null),
  ticketId: z.string().uuid().optional().nullable().transform((v) => v || null),
  supplierId: z.string().uuid().optional().nullable().transform((v) => v || null),
  estimatedCents: money.optional().nullable().transform((v) => v ?? null),
  publicNotice: z.boolean().default(false),
});
export type WorkOrderInput = z.infer<typeof workOrderInputSchema>;

export const quoteInputSchema = z.object({
  supplierId: z.string().uuid('Escolha o fornecedor'),
  amountCents: money,
  deadlineDays: z.number().int().min(1, 'De 1 a 365 dias').max(365, 'De 1 a 365 dias'),
  validUntil: isoDate,
  notes: optText(500),
});
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const selectQuoteSchema = z.object({ quoteId: z.string().uuid() });
export const approveSchema = z.object({
  /** Obrigatório quando o nível é conselho (ata ou mensagem do conselho) ou assembleia (ata). */
  note: z.string().trim().max(300).optional().nullable().transform((v) => v || null),
  overrideBlockedSupplier: z.string().trim().min(10, 'Explique a liberação (mínimo de 10 caracteres)').max(300).optional(),
});
export const scheduleSchema = z.object({ supplierId: z.string().uuid('Escolha o fornecedor'), scheduledFor: z.string().datetime('Data e hora inválidas'), overrideBlockedSupplier: z.string().trim().min(10).max(300).optional() });
export const checklistUpdateSchema = z.object({ items: z.array(z.object({ text: z.string().min(2).max(120), done: z.boolean() })).max(40) });
export const completeSchema = z.object({ warrantyDays: z.number().int().min(0).max(3650).default(0) });
export const acceptSchema = z.object({ rating: z.number().int().min(1, 'De 1 a 5').max(5, 'De 1 a 5'), comment: optText(500) });
export const rejectSchema = z.object({ reason: reason() });
export const cancelSchema = z.object({ reason: reason() });
export const endSchema = z.object({ reason: reason(5) });

// ---------- Visões ----------

export interface AssetView {
  id: string;
  name: string;
  category: AssetCategory;
  location: string | null;
  publicVisible: boolean;
  defaultSupplierName: string | null;
  openOrders: number;
  nextDue: string | null;
  worstDocument: DocumentStatus | null;
}
export interface PlanView {
  id: string;
  assetId: string;
  assetName: string;
  title: string;
  intervalUnit: IntervalUnit;
  intervalCount: number;
  leadDays: number;
  nextDue: string;
  supplierName: string | null;
  upcoming: string[];
}
export interface SupplierView {
  id: string;
  kind: 'company' | 'individual';
  name: string;
  document: string; // CNPJ completo ou CPF mascarado
  specialties: string[];
  email: string | null;
  phone: string | null;
  ratingAvg: number | null;
  ratingCount: number;
  blocked: boolean;
  blockReason: string | null;
}
export interface DocumentView {
  id: string;
  kind: DocumentKind;
  title: string;
  assetName: string | null;
  supplierName: string | null;
  issuedAt: string;
  expiresAt: string;
  status: DocumentStatus;
  daysLeft: number;
  band: number | null;
}
export interface QuoteView {
  id: string;
  supplierId: string;
  supplierName: string;
  amountCents: number;
  deadlineDays: number;
  validUntil: string;
  notes: string | null;
  selected: boolean;
}
export interface WorkOrderListItem {
  id: string;
  protocol: number;
  origin: WorkOrderOrigin;
  title: string;
  priority: (typeof TICKET_PRIORITIES)[number];
  status: WorkOrderStatus;
  assetName: string | null;
  supplierName: string | null;
  estimatedCents: number | null;
  scheduledFor: string | null;
  planDue: string | null;
  inWarranty: boolean;
  ticketProtocol: number | null;
  createdAt: string;
}
export interface WorkOrderDetail extends WorkOrderListItem {
  description: string | null;
  assetId: string | null;
  supplierId: string | null;
  ticketId: string | null;
  approvedCents: number | null;
  approvalLevel: ApprovalLevel | null;
  approvalNote: string | null;
  blockedOverride: string | null;
  startedAt: string | null;
  completedAt: string | null;
  acceptedAt: string | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  warrantyUntil: string | null;
  rating: number | null;
  checklist: { text: string; done: boolean }[];
  publicNotice: boolean;
  quotes: QuoteView[];
  requirement: { level: ApprovalLevel; needsQuotes: boolean; minQuotes: number } | null;
  blockers: string[];
  events: { kind: string; from: string | null; to: string | null; note: string | null; at: string; actor: string | null }[];
  /** Ações possíveis agora, calculadas no servidor com as regras acima. */
  actions: string[];
}
export interface MaintenanceKpis {
  openOrders: number;
  awaitingApproval: number;
  overduePreventive: number;
  documentsExpired: number;
  documentsExpiring: number;
  completed30d: number;
  avgRating: number | null;
}
export interface PublicMaintenance {
  id: string;
  title: string;
  assetName: string;
  status: WorkOrderStatus;
  scheduledFor: string | null;
}

// ---------- OS atribuída (prestador ou zelador com login) ----------

/** Quem pode receber OS atribuída: papéis com a permissão `maintenance.assigned`. */
export const ASSIGNEE_ROLES: readonly Role[] = ['service_provider', 'concierge'];
export const woAssignSchema = z.object({ userId: z.string().uuid().nullable() });
export const assignedNoteSchema = z.object({ note: z.string().trim().min(3, 'Escreva pelo menos 3 caracteres').max(500) });
export const assignedHoldSchema = z.object({ reason: reason() });

/** O que o executante vê: sem valores, cotações, aprovação, fornecedores concorrentes nem dados do chamado. */
export interface AssignedWorkOrder {
  id: string;
  protocol: number;
  title: string;
  description: string | null;
  priority: WorkOrderListItem['priority'];
  status: WorkOrderStatus;
  assetName: string | null;
  scheduledFor: string | null;
  checklist: { text: string; done: boolean }[];
  /** Comentários e mudanças de estado; nunca valores. */
  notes: { at: string; actor: string | null; kind: string; text: string | null }[];
  /** Chegadas e saídas do executante (app de campo). */
  visits: { arrivedAt: string; leftAt: string | null }[];
  /** Há visita aberta: o executante está no local. */
  onSite: boolean;
}
/** Estados em que o executante age; depois de concluída só a gestão decide (aceitar ou recusar). */
export const ASSIGNEE_ACTIVE_STATUSES: readonly WorkOrderStatus[] = ['scheduled', 'in_progress', 'on_hold', 'rejected'];
export interface AssigneeOption { userId: string; name: string; roles: Role[] }

// ---------- Histórico da OS ----------

export const WO_EVENT_LABELS: Record<string, string> = {
  created: 'OS aberta',
  draft: 'Rascunho criado',
  assigned: 'Atribuída ao responsável',
  unassigned: 'Responsável retirado',
  comment: 'Observação',
  checklist: 'Checklist atualizado',
  quote_added: 'Cotação registrada',
  quote_selected: 'Cotação escolhida',
  cancelled: 'OS cancelada',
  status_changed: 'Situação alterada',
};

/** Texto do evento do histórico em português: "Situação: Agendada", "Atribuída ao responsável", "Observação: …". */
export function describeWorkOrderEvent(e: { kind: string; to?: string | null; note?: string | null }): string {
  const base =
    e.kind === 'status_changed' && e.to ? `Situação: ${WO_STATUS_LABELS[e.to as WorkOrderStatus] ?? e.to}` : (WO_EVENT_LABELS[e.kind] ?? 'Atualização');
  const showNote = e.note && e.kind !== 'quote_added' && e.kind !== 'quote_selected';
  return showNote ? `${base}: ${e.note}` : base;
}

// ---------- App de campo (fase 2, item 4) ----------

/** Ações do executante que o app de campo envia (ao vivo ou, sem sinal, da fila). */
export const FIELD_ACTIONS = ['start', 'hold', 'resume', 'checklist', 'notes', 'complete', 'arrive', 'leave'] as const;
export type FieldAction = (typeof FIELD_ACTIONS)[number];
export const FIELD_ACTION_LABELS: Record<FieldAction, string> = {
  start: 'Iniciar o serviço', hold: 'Pausar', resume: 'Retomar', checklist: 'Checklist', notes: 'Observação', complete: 'Concluir', arrive: 'Cheguei ao local', leave: 'Saí do local',
};
export const idempotencyKeySchema = z.string().uuid();
/** Visita: o horário vem do aparelho (pode ter sido feita sem sinal). Aceita até 72 h atrás e até 5 min à frente. */
export const visitSchema = z.object({ at: z.string().datetime({ offset: true }).optional() });
export const VISIT_MAX_AGE_MS = 72 * 3_600_000;
export function visitMoment(at: string | undefined, now = Date.now()): { ok: true; iso: string } | { ok: false; message: string } {
  if (!at) return { ok: true, iso: new Date(now).toISOString() };
  const t = Date.parse(at);
  if (t > now + 5 * 60_000) return { ok: false, message: 'O horário informado está no futuro' };
  if (t < now - VISIT_MAX_AGE_MS) return { ok: false, message: 'O horário informado é antigo demais (limite de 72 horas)' };
  return { ok: true, iso: new Date(t).toISOString() };
}
/** "1 h 20 min" a partir de milissegundos. */
export function formatDuration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  return h ? `${h} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

export interface FieldDay { onSite: AssignedWorkOrder[]; inProgress: AssignedWorkOrder[]; today: AssignedWorkOrder[]; late: AssignedWorkOrder[]; upcoming: AssignedWorkOrder[]; waiting: AssignedWorkOrder[]; done: AssignedWorkOrder[] }
const dayBR = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
/** Agenda do dia do executante (fuso de Brasília): no local primeiro, depois em andamento, hoje, atrasadas, próximas, aguardando data e concluídas. */
export function fieldDay(list: readonly AssignedWorkOrder[], now = new Date().toISOString()): FieldDay {
  const today = dayBR(now);
  const out: FieldDay = { onSite: [], inProgress: [], today: [], late: [], upcoming: [], waiting: [], done: [] };
  for (const w of list) {
    if (w.status === 'completed') out.done.push(w);
    else if (w.onSite) out.onSite.push(w);
    else if (w.status === 'in_progress' || w.status === 'on_hold') out.inProgress.push(w);
    else if (!w.scheduledFor) out.waiting.push(w);
    else {
      const d = dayBR(w.scheduledFor);
      (d === today ? out.today : d < today ? out.late : out.upcoming).push(w);
    }
  }
  return out;
}

/** Efeito local de uma ação do app de campo, para o aparelho mostrar o estado real mesmo antes de enviar (sem sinal). Não decide nada: o servidor revalida tudo. */
export function applyFieldAction(wo: AssignedWorkOrder, action: FieldAction, body: Record<string, unknown> = {}, at = new Date().toISOString()): AssignedWorkOrder {
  const note = (text: string): AssignedWorkOrder['notes'][number] => ({ at, actor: null, kind: 'comment', text });
  switch (action) {
    case 'start':
    case 'resume': return { ...wo, status: 'in_progress' };
    case 'hold': return { ...wo, status: 'on_hold', notes: [note(`Pausada: ${String(body.reason ?? '')}`), ...wo.notes] };
    case 'checklist': return { ...wo, checklist: Array.isArray(body.items) ? (body.items as AssignedWorkOrder['checklist']) : wo.checklist };
    case 'notes': return { ...wo, notes: [note(String(body.note ?? '')), ...wo.notes] };
    case 'complete': return { ...wo, status: 'completed', onSite: false, visits: wo.visits.map((v) => (v.leftAt ? v : { ...v, leftAt: at })) };
    case 'arrive': return wo.onSite ? wo : { ...wo, onSite: true, visits: [{ arrivedAt: at, leftAt: null }, ...wo.visits] };
    case 'leave': return { ...wo, onSite: false, visits: wo.visits.map((v) => (v.leftAt ? v : { ...v, leftAt: at })) };
  }
}
