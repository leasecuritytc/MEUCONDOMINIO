import { z } from 'zod';

/**
 * Relatórios e documentação sob solicitação (ADR-0022).
 * O condomínio SOLICITA (ex.: consultoria, documento para assembleia, banco ou seguradora);
 * só o superadmin GERA e LÊ o documento, e entrega fora da plataforma.
 * O conteúdo é só agregado (contagens e valores): nada de nome, CPF, e-mail ou telefone.
 */

export const REPORT_KINDS = ['consultoria', 'financeiro', 'chamados', 'manutencao', 'cadastro', 'privacidade'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_KIND_LABELS: Record<ReportKind, { title: string; description: string }> = {
  consultoria: { title: 'Consultoria completa', description: 'Visão geral do condomínio: cadastro, financeiro, chamados, manutenção, avisos e privacidade.' },
  financeiro: { title: 'Financeiro', description: 'Emitido, recebido, em aberto e inadimplência no período.' },
  chamados: { title: 'Chamados', description: 'Volume por tipo e situação, prazos e avaliação.' },
  manutencao: { title: 'Manutenção', description: 'Ordens de serviço por situação, valores aprovados e preventivas.' },
  cadastro: { title: 'Cadastro e ocupação', description: 'Unidades, ocupação, moradores, veículos e pets (sem dados pessoais).' },
  privacidade: { title: 'Privacidade (LGPD)', description: 'Pedidos de titulares e incidentes de segurança no período.' },
};

export const REPORT_SECTIONS = ['cadastro', 'financeiro', 'chamados', 'manutencao', 'avisos', 'privacidade'] as const;
export type ReportSectionKey = (typeof REPORT_SECTIONS)[number];
export const REPORT_SECTION_TITLES: Record<ReportSectionKey, string> = {
  cadastro: 'Cadastro e ocupação',
  financeiro: 'Financeiro',
  chamados: 'Chamados',
  manutencao: 'Manutenção',
  avisos: 'Comunicação (avisos)',
  privacidade: 'Privacidade (LGPD)',
};

/** Seções que cada tipo de relatório contém. */
export function sectionsFor(kind: ReportKind): readonly ReportSectionKey[] {
  return kind === 'consultoria' ? REPORT_SECTIONS : [kind];
}

export const REPORT_STATUSES = ['requested', 'in_progress', 'delivered', 'rejected', 'cancelled'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  requested: 'Solicitado',
  in_progress: 'Em preparação',
  delivered: 'Entregue',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
};
export const REPORT_OPEN_STATUSES: readonly ReportStatus[] = ['requested', 'in_progress'];

/** Período máximo de um relatório: 5 anos (mesma guarda dos registros). */
export const REPORT_MAX_DAYS = 1830;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)');
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function periodRefine(v: { periodFrom: string; periodTo: string }, ctx: z.RefinementCtx) {
  if (Number.isNaN(Date.parse(`${v.periodFrom}T00:00:00Z`))) ctx.addIssue({ code: 'custom', path: ['periodFrom'], message: 'Data inválida' });
  if (Number.isNaN(Date.parse(`${v.periodTo}T00:00:00Z`))) ctx.addIssue({ code: 'custom', path: ['periodTo'], message: 'Data inválida' });
  const d = daysBetween(v.periodFrom, v.periodTo);
  if (d < 0) ctx.addIssue({ code: 'custom', path: ['periodTo'], message: 'O fim do período deve ser igual ou posterior ao início' });
  if (d > REPORT_MAX_DAYS) ctx.addIssue({ code: 'custom', path: ['periodTo'], message: 'O período pode ter no máximo 5 anos' });
}

export const reportRequestInputSchema = z
  .object({
    kind: z.enum(REPORT_KINDS, { error: 'Escolha o tipo de relatório' }),
    purpose: z.string().trim().min(10, 'Explique para que serve o documento (mín. 10 caracteres)').max(1000),
    periodFrom: day,
    periodTo: day,
  })
  .superRefine(periodRefine);
export type ReportRequestInput = z.infer<typeof reportRequestInputSchema>;

export const reportCancelSchema = z.object({ reason: z.string().trim().min(5, 'Informe o motivo (mín. 5 caracteres)').max(500) });

/** Geração pelo superadmin: a partir de uma solicitação ou por iniciativa própria (consultoria). */
export const reportGenerateSchema = z
  .object({
    tenantId: z.uuid('Escolha o condomínio'),
    requestId: z.uuid().optional(),
    kind: z.enum(REPORT_KINDS, { error: 'Escolha o tipo de relatório' }),
    periodFrom: day,
    periodTo: day,
  })
  .superRefine(periodRefine);
export type ReportGenerateInput = z.infer<typeof reportGenerateSchema>;

export const reportCloseSchema = z.object({
  outcome: z.enum(['delivered', 'rejected']),
  note: z.string().trim().min(5, 'Registre como foi entregue ou por que foi recusado (mín. 5 caracteres)').max(1000),
});

// ---------- Conteúdo do documento ----------

/** Unidade de cada valor. Dinheiro em centavos; percentual em pontos-base (1% = 100). */
export type ReportUnit = 'count' | 'cents' | 'bp' | 'days' | 'hours';

export interface ReportMetric {
  key: string;
  label: string;
  value: number | null;
  unit: ReportUnit;
}
export interface ReportTable {
  caption: string;
  columns: string[];
  units: (ReportUnit | 'text')[];
  rows: (string | number | null)[][];
}
export interface ReportSection {
  key: ReportSectionKey;
  title: string;
  metrics: ReportMetric[];
  tables: ReportTable[];
}
export interface ReportContent {
  version: 1;
  tenant: { id: string; legalName: string; cnpj: string };
  kind: ReportKind;
  period: { from: string; to: string };
  generatedAt: string;
  generatedBy: string;
  purpose: string | null;
  sections: ReportSection[];
  notes: string[];
}

/** Razão em pontos-base com inteiros (sem float acumulado). Denominador zero = null. */
export function ratioBp(part: number, total: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return Math.round((part * 10_000) / total);
}

/** Formata um valor do relatório para exibição (pt-BR). */
export function formatReportValue(value: number | string | null, unit: ReportUnit | 'text'): string {
  if (value === null || value === undefined) return '—';
  if (unit === 'text' || typeof value === 'string') return String(value);
  switch (unit) {
    case 'cents':
      return (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    case 'bp':
      return `${(value / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    case 'days':
      return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia(s)`;
    case 'hours':
      return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
    default:
      return value.toLocaleString('pt-BR');
  }
}

/** Campos que nunca podem aparecer num relatório (verificação defensiva antes de gravar). */
const PII_KEYS = /(^|_)(cpf|email|phone|telefone|full_name|fullName|plate|placa|birth)/i;
export function findPiiKeys(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findPiiKeys(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [...(PII_KEYS.test(k) ? [`${path}.${k}`] : []), ...findPiiKeys(v, `${path}.${k}`)]);
  }
  return [];
}

// ---------- Vistas ----------

/** O que o condomínio vê: só a solicitação e a situação, nunca o documento. */
export interface ReportRequestView {
  id: string;
  kind: ReportKind;
  purpose: string;
  periodFrom: string;
  periodTo: string;
  status: ReportStatus;
  requestedAt: string;
  requestedByName: string;
  closedAt: string | null;
  closeNote: string | null;
}

export interface PlatformReportRequestView extends ReportRequestView {
  tenantId: string;
  tenantName: string;
  documents: number;
}

export interface ReportDocumentSummary {
  id: string;
  tenantId: string;
  tenantName: string;
  requestId: string | null;
  kind: ReportKind;
  periodFrom: string;
  periodTo: string;
  generatedAt: string;
  generatedByName: string;
  contentSha256: string;
}

export interface ReportDocumentView extends ReportDocumentSummary {
  content: ReportContent;
}

// ---------- Dashboard do superadmin ----------

export interface PlatformDashboardTenantRow {
  tenantId: string;
  legalName: string;
  status: string;
  contractedUnits: number;
  activeUnits: number;
  openTickets: number;
  openWorkOrders: number;
  overdueCents: number;
  pendingReportRequests: number;
}

export interface PlatformDashboard {
  generatedAt: string;
  tenants: { total: number; byStatus: Record<string, number>; contractedUnits: number };
  totals: {
    activeUnits: number;
    activePeople: number;
    openTickets: number;
    openWorkOrders: number;
    overdueCharges: number;
    overdueCents: number;
    receivedMonthCents: number;
    pendingReportRequests: number;
    openLgpdRequests: number;
    openIncidents: number;
    activePlatformAdmins: number;
  };
  perTenant: PlatformDashboardTenantRow[];
}
