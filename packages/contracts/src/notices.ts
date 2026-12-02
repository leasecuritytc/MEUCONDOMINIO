import { z } from 'zod';
import { STAFF_FUNCTIONS } from './staff.js';

/**
 * Quadro de avisos (M03, sprint S5). O mural (in_app) é sempre usado; push, e-mail, WhatsApp e SMS são a fase 2
 * (ver channels.ts), hoje com adaptadores simulados até haver credenciais reais.
 */

export const NOTICE_CHANNELS = ['in_app', 'push', 'email', 'whatsapp', 'sms'] as const;
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];
/** Canais com entrega implementada. */
export const ACTIVE_CHANNELS: readonly NoticeChannel[] = ['in_app', 'push', 'email', 'whatsapp', 'sms'];

export const NOTICE_CATEGORIES = ['general', 'maintenance', 'financial', 'security', 'event', 'assembly', 'rule'] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];
export const NOTICE_CATEGORY_LABELS: Record<NoticeCategory, string> = {
  general: 'Geral',
  maintenance: 'Manutenção',
  financial: 'Financeiro',
  security: 'Segurança',
  event: 'Evento',
  assembly: 'Assembleia',
  rule: 'Regras',
};

export const NOTICE_PRIORITIES = ['normal', 'important', 'urgent'] as const;
export type NoticePriority = (typeof NOTICE_PRIORITIES)[number];
export const NOTICE_PRIORITY_LABELS: Record<NoticePriority, string> = { normal: 'Normal', important: 'Importante', urgent: 'Urgente' };

export const NOTICE_STATUSES = ['draft', 'scheduled', 'published', 'archived'] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];
export const NOTICE_STATUS_LABELS: Record<NoticeStatus, string> = { draft: 'Rascunho', scheduled: 'Agendado', published: 'Publicado', archived: 'Arquivado' };

export const MAX_PINNED = 3;
/** Antecedência mínima para agendar. */
export const MIN_SCHEDULE_MINUTES = 5;
/** Quem confirma uma publicação urgente digita esta palavra. */
export const URGENT_CONFIRMATION = 'URGENTE';

/** Vínculos que a segmentação aceita (reflete occupancies.relation). */
export const AUDIENCE_RELATIONS = ['owner', 'tenant', 'dependent'] as const;
export type AudienceRelation = (typeof AUDIENCE_RELATIONS)[number];
export const AUDIENCE_RELATION_LABELS: Record<AudienceRelation, string> = { owner: 'Proprietários', tenant: 'Inquilinos', dependent: 'Dependentes' };

/** Papéis que a segmentação por função aceita (ex.: conselho). */
export const AUDIENCE_ROLES = ['syndic', 'sub_syndic', 'council', 'manager', 'concierge'] as const;
export const AUDIENCE_ROLE_LABELS: Record<(typeof AUDIENCE_ROLES)[number], string> = {
  syndic: 'Síndico',
  sub_syndic: 'Subsíndico',
  council: 'Conselho',
  manager: 'Administração',
  concierge: 'Portaria',
};

const ids = z.array(z.string().uuid()).min(1, 'Escolha ao menos um').max(500);

export const audienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('structures'), structureIds: ids }),
  z.object({ kind: z.literal('units'), unitIds: ids }),
  z.object({ kind: z.literal('occupancy'), types: z.array(z.enum(AUDIENCE_RELATIONS)).min(1, 'Escolha ao menos um vínculo') }),
  z.object({
    kind: z.literal('staff'),
    functions: z.array(z.enum(STAFF_FUNCTIONS)).max(20).optional(),
    serviceCompanyIds: z.array(z.string().uuid()).max(100).optional(),
  }),
  z.object({ kind: z.literal('roles'), roles: z.array(z.enum(AUDIENCE_ROLES)).min(1, 'Escolha ao menos uma função') }),
]);
export type Audience = z.infer<typeof audienceSchema>;

export const audienceListSchema = z.array(audienceSchema).min(1, 'Escolha o público').max(20);

/** HTML bruto não entra no texto do aviso: só Markdown. */
const RAW_HTML = /<\s*\/?\s*[a-z][^>]*>/i;

const noticeBase = {
  title: z.string().trim().min(5, 'Mínimo de 5 caracteres').max(120, 'Máximo de 120 caracteres'),
  bodyMarkdown: z
    .string()
    .trim()
    .min(10, 'Escreva ao menos 10 caracteres')
    .max(10000, 'Máximo de 10.000 caracteres')
    .refine((v) => !RAW_HTML.test(v), 'HTML não é permitido; use Markdown'),
  category: z.enum(NOTICE_CATEGORIES),
  priority: z.enum(NOTICE_PRIORITIES),
  audience: audienceListSchema,
  channels: z
    .array(z.enum(NOTICE_CHANNELS))
    .min(1)
    .refine((c) => c.includes('in_app'), 'O mural é sempre usado')
    .refine((c) => c.every((x) => ACTIVE_CHANNELS.includes(x)), 'Este canal ainda não está disponível'),
  requiresAck: z.boolean(),
  pinned: z.boolean(),
  expiresAt: z.string().datetime({ offset: true }).nullish(),
};

export const noticeInputSchema = z.object({
  ...noticeBase,
  priority: noticeBase.priority.default('normal'),
  channels: noticeBase.channels.default(['in_app']),
  requiresAck: noticeBase.requiresAck.default(false),
  pinned: noticeBase.pinned.default(false),
});
export type NoticeInput = z.infer<typeof noticeInputSchema>;

/** Sem padrões: só o que veio no corpo muda. */
export const noticeUpdateSchema = z.object(noticeBase).partial().refine((v) => Object.keys(v).length > 0, 'Nada para alterar');
export type NoticeUpdate = z.infer<typeof noticeUpdateSchema>;

export const publishNoticeSchema = z.object({ confirmUrgent: z.string().optional() });
export const scheduleNoticeSchema = z.object({ scheduledAt: z.string().datetime({ offset: true }) });
export const archiveNoticeSchema = z.object({ reason: z.string().trim().min(3, 'Diga o motivo').max(200) });

/** Agendamento: ao menos 5 minutos à frente. */
export function checkSchedule(scheduledAt: Date, now = new Date()): string | null {
  return scheduledAt.getTime() < now.getTime() + MIN_SCHEDULE_MINUTES * 60_000 ? `Agende com ao menos ${MIN_SCHEDULE_MINUTES} minutos de antecedência` : null;
}

/** Expiração depois da publicação (ou do agendamento) e no futuro. */
export function checkExpiry(expiresAt: Date | null | undefined, start: Date | null, now = new Date()): string | null {
  if (!expiresAt) return null;
  if (expiresAt.getTime() <= now.getTime()) return 'A expiração precisa estar no futuro';
  if (start && expiresAt.getTime() <= start.getTime()) return 'A expiração precisa ser depois da publicação';
  return null;
}

/** Urgente só publica com a palavra de confirmação. */
export const urgentConfirmed = (priority: NoticePriority, typed: string | undefined) => priority !== 'urgent' || typed?.trim().toUpperCase() === URGENT_CONFIRMATION;

// ---------- Visões ----------

export interface NoticeCard {
  id: string;
  title: string;
  excerpt: string;
  category: NoticeCategory;
  priority: NoticePriority;
  pinned: boolean;
  requiresAck: boolean;
  publishedAt: string;
  expiresAt: string | null;
  edited: boolean;
  /** Só para quem recebeu: ainda não abriu / ainda não deu ciência. */
  unread: boolean;
  pendingAck: boolean;
}

export interface NoticeVersionView {
  version: number;
  title: string;
  bodyMarkdown: string;
  editedAt: string;
}

export interface NoticeDetail extends NoticeCard {
  bodyMarkdown: string;
  authorName: string | null;
  version: number;
  versions: NoticeVersionView[];
  acknowledgedAt: string | null;
}

export interface NoticeManageItem {
  id: string;
  title: string;
  category: NoticeCategory;
  priority: NoticePriority;
  status: NoticeStatus;
  pinned: boolean;
  requiresAck: boolean;
  scheduledAt: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  recipients: number;
  opened: number;
  acknowledged: number;
  updatedAt: string;
}

export interface NoticeManageDetail extends NoticeManageItem {
  bodyMarkdown: string;
  audience: Audience[];
  channels: NoticeChannel[];
  version: number;
  archiveReason: string | null;
}

export interface AudiencePreview {
  people: number;
  units: number;
  withoutLogin: number;
}

export interface NoticeReport {
  noticeId: string;
  title: string;
  status: NoticeStatus;
  publishedAt: string | null;
  recipients: number;
  withoutLogin: number;
  opened: number;
  acknowledged: number;
  requiresAck: boolean;
  /** Quem ainda não deu ciência (só nome e unidade, sem dados sensíveis). */
  pending: { personId: string; name: string; unitLabel: string | null }[];
}

/** Trecho curto, sem marcações Markdown, para o cartão do mural. */
export function excerptOf(markdown: string, max = 160): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length <= max ? plain : `${plain.slice(0, max - 1).trimEnd()}…`;
}

/** Pode aparecer no mural: publicado e não expirado. */
export function isLive(n: { status: NoticeStatus; expiresAt: string | null }, now = new Date()): boolean {
  return n.status === 'published' && (!n.expiresAt || new Date(n.expiresAt).getTime() > now.getTime());
}
