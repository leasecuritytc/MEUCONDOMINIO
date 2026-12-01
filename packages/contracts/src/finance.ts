import { z } from 'zod';
import { allocate, cents, type Cents } from './money.js';

/**
 * Financeiro (M05, sprint S7). Dinheiro sempre em centavos inteiros; rateio com `allocate` (soma exata).
 * Aqui ficam as regras puras: rateio, estados da cobrança, aging e validações. O Asaas é só o meio de cobrança.
 */

export const CHARGE_KINDS = ['ordinary', 'reserve', 'extra', 'fine', 'other'] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];
export const CHARGE_KIND_LABELS: Record<ChargeKind, string> = { ordinary: 'Taxa ordinária', reserve: 'Fundo de reserva', extra: 'Taxa extra', fine: 'Multa', other: 'Outra' };
export const PERIOD_KINDS = ['ordinary', 'reserve', 'extra'] as const;

export const CHARGE_STATUSES = ['pending', 'confirmed', 'received', 'overdue', 'received_late', 'renegotiated', 'cancelled', 'refunded'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];
export const CHARGE_STATUS_LABELS: Record<ChargeStatus, string> = {
  pending: 'A vencer',
  confirmed: 'Pagamento confirmado',
  received: 'Pago',
  overdue: 'Em atraso',
  received_late: 'Pago com atraso',
  renegotiated: 'Renegociado',
  cancelled: 'Cancelado',
  refunded: 'Estornado',
};
/** Estados em que a cobrança já não depende de ninguém (a competência só fecha com todas nesses estados). */
export const TERMINAL_CHARGE_STATUSES: readonly ChargeStatus[] = ['received', 'received_late', 'confirmed', 'renegotiated', 'cancelled', 'refunded'];
export const PAID_STATUSES: readonly ChargeStatus[] = ['received', 'received_late', 'confirmed'];
export const OPEN_STATUSES: readonly ChargeStatus[] = ['pending', 'overdue'];

export const PERIOD_STATUSES = ['draft', 'approved', 'issuing', 'issued', 'closed'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];
export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = { draft: 'Rascunho', approved: 'Aprovada', issuing: 'Emitindo', issued: 'Emitida', closed: 'Fechada' };

export const SPLIT_METHODS = ['ideal_fraction', 'equal', 'area'] as const;
export type SplitMethod = (typeof SPLIT_METHODS)[number];
export const SPLIT_METHOD_LABELS: Record<SplitMethod, string> = { ideal_fraction: 'Fração ideal', equal: 'Igualitário', area: 'Área (m²)' };

export const ASAAS_MODES = ['mock', 'sandbox', 'production'] as const;
export type AsaasMode = (typeof ASAAS_MODES)[number];
export const CONNECTION_STATUSES = ['not_connected', 'validating', 'connected', 'disconnected'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** Código Civil, art. 1.336 §1º: multa até 2% e juros de mora até 1% ao mês (salvo convenção). Em pontos-base. */
export const MAX_FINE_BP = 200;
export const MAX_INTEREST_BP = 100;

// ---------- Estados da cobrança (webhook) ----------

export const ASAAS_EVENTS = ['PAYMENT_CREATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_UPDATED'] as const;

/**
 * Máquina de estados. Eventos fora de ordem nunca fazem a cobrança regredir:
 * pago não volta a pendente/atrasado; só pode ser estornado.
 * Devolve `null` quando o evento não muda nada.
 */
export function nextChargeStatus(current: ChargeStatus, event: string, ctx: { late?: boolean } = {}): ChargeStatus | null {
  if (current === 'cancelled' || current === 'refunded' || current === 'renegotiated') return null;
  switch (event) {
    case 'PAYMENT_CONFIRMED':
      return current === 'pending' || current === 'overdue' ? 'confirmed' : null;
    case 'PAYMENT_RECEIVED': {
      if (current === 'received' || current === 'received_late') return null;
      return ctx.late ? 'received_late' : 'received';
    }
    case 'PAYMENT_OVERDUE':
      return current === 'pending' ? 'overdue' : null;
    case 'PAYMENT_DELETED':
      return PAID_STATUSES.includes(current) ? null : 'cancelled';
    case 'PAYMENT_REFUNDED':
      return PAID_STATUSES.includes(current) ? 'refunded' : null;
    default:
      return null;
  }
}

/** A vencer que passou do vencimento conta como atrasada mesmo antes do aviso do Asaas. */
export function effectiveChargeStatus(status: ChargeStatus, dueDate: string, today: string): ChargeStatus {
  return status === 'pending' && dueDate < today ? 'overdue' : status;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const AGING_BUCKETS = ['0-30', '31-60', '61-90', '90+'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];
export function agingBucket(daysOverdue: number): AgingBucket {
  if (daysOverdue <= 30) return '0-30';
  if (daysOverdue <= 60) return '31-60';
  if (daysOverdue <= 90) return '61-90';
  return '90+';
}

// ---------- Rateio ----------

export interface SplitUnit {
  unitId: string;
  label: string;
  idealFraction: string | null;
  areaM2: string | null;
}
export interface SplitLine {
  unitId: string;
  label: string;
  amountCents: Cents;
}
export interface SplitResult {
  lines: SplitLine[];
  problems: string[];
}

/** Soma das frações ideais tem de dar 1 (tolerância de 0,0001). */
export function fractionsSum(fractions: readonly string[]): number {
  return fractions.reduce((a, f) => a + Number(f), 0);
}

/**
 * Rateia o total entre as unidades. A soma das parcelas é sempre o total exato (maior resto).
 * Devolve `problems` em vez de lançar: a prévia mostra o que impede a aprovação.
 */
export function splitPeriod(method: SplitMethod, total: Cents, units: readonly SplitUnit[]): SplitResult {
  const problems: string[] = [];
  if (units.length === 0) return { lines: [], problems: ['Nenhuma unidade ativa para ratear'] };
  let weights: (string | number)[];
  if (method === 'equal') {
    weights = units.map(() => 1);
  } else if (method === 'ideal_fraction') {
    const missing = units.filter((u) => !u.idealFraction);
    if (missing.length) problems.push(`${missing.length} unidade(s) sem fração ideal`);
    weights = units.map((u) => u.idealFraction ?? '0');
    const sum = fractionsSum(units.map((u) => u.idealFraction ?? '0'));
    if (!missing.length && Math.abs(sum - 1) > 0.0001) problems.push(`A soma das frações ideais é ${sum.toFixed(6)}, e deveria ser 1`);
  } else {
    const missing = units.filter((u) => !u.areaM2);
    if (missing.length) problems.push(`${missing.length} unidade(s) sem área (m²)`);
    weights = units.map((u) => u.areaM2 ?? '0');
  }
  if (problems.length || weights.every((w) => Number(w) === 0)) return { lines: [], problems: problems.length ? problems : ['Os pesos do rateio são todos zero'] };
  const parts = allocate(total, weights);
  const lines = units.map((u, i) => ({ unitId: u.unitId, label: u.label, amountCents: parts[i]! })).filter((l) => l.amountCents > 0);
  return { lines, problems };
}

// ---------- Entrada ----------

export const competenceSchema = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'Use o formato AAAA-MM');
const isoDate = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'Data inválida').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Data inválida');
const money = z
  .number('Informe o valor')
  .int('Valor em centavos inteiros')
  .positive('O valor deve ser maior que zero')
  .max(1_000_000_000_00, 'Valor alto demais')
  .transform((v) => cents(v));

export const periodInputSchema = z.object({
  competence: competenceSchema,
  description: z.string().trim().min(3, 'Mínimo de 3 caracteres').max(120),
  kind: z.enum(PERIOD_KINDS),
  method: z.enum(SPLIT_METHODS),
  totalCents: money,
  dueDate: isoDate,
});
export type PeriodInput = z.infer<typeof periodInputSchema>;

export const financeSettingsSchema = z
  .object({
    dueDay: z.number().int().min(1, 'De 1 a 28').max(28, 'De 1 a 28'),
    fineBp: z.number().int().min(0).max(MAX_FINE_BP, 'A multa não pode passar de 2% (art. 1.336 do Código Civil)'),
    interestBp: z.number().int().min(0).max(MAX_INTEREST_BP, 'Os juros não podem passar de 1% ao mês'),
    discountBp: z.number().int().min(0).max(2000),
    discountDays: z.number().int().min(0).max(30),
  })
  .refine((v) => (v.discountBp === 0) === (v.discountDays === 0), { path: ['discountDays'], message: 'Informe o desconto e os dias de antecedência juntos' });
export type FinanceSettings = z.infer<typeof financeSettingsSchema>;
export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = { dueDay: 10, fineBp: 200, interestBp: 100, discountBp: 0, discountDays: 0 };

export const connectAsaasSchema = z.object({
  mode: z.enum(ASAAS_MODES),
  apiKey: z.string().trim().min(10, 'Cole a chave de API completa').max(300),
});
export const disconnectAsaasSchema = z.object({ reason: z.string().trim().min(5, 'Diga o motivo').max(200) });
export const manualPaymentSchema = z.object({ reason: z.string().trim().min(10, 'Explique o pagamento (mínimo de 10 caracteres)').max(300) });
export const cancelChargeSchema = z.object({ reason: z.string().trim().min(5, 'Diga o motivo').max(200) });
export const standaloneChargeSchema = z.object({
  unitId: z.string().uuid('Escolha a unidade'),
  kind: z.enum(['extra', 'other']),
  description: z.string().trim().min(3).max(200),
  amountCents: money,
  dueDate: isoDate,
});
export const webhookPayloadSchema = z.object({
  id: z.string().min(3).max(120),
  event: z.string().min(3).max(60),
  payment: z.object({ id: z.string().min(3).max(60), value: z.number().optional(), paymentDate: z.string().nullish(), status: z.string().optional() }).optional(),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

// ---------- Visões ----------

export interface ConnectionView {
  status: ConnectionStatus;
  mode: AsaasMode | null;
  /** Só os 4 últimos caracteres; a chave nunca volta. */
  keyLast4: string | null;
  accountCnpj: string | null;
  connectedAt: string | null;
  disconnectReason: string | null;
}

export interface PeriodView {
  id: string;
  competence: string;
  description: string;
  kind: ChargeKind;
  method: SplitMethod;
  totalCents: number;
  dueDate: string;
  status: PeriodStatus;
  charges: { total: number; issued: number; failed: number; paid: number; open: number };
}

export interface PeriodPreview {
  period: PeriodView;
  lines: { unitId: string; label: string; amountCents: number; payerName: string | null; payerHasCpf: boolean }[];
  problems: string[];
  sumCents: number;
  canApprove: boolean;
}

export interface ChargeView {
  id: string;
  unitId: string;
  unitLabel: string;
  payerName: string;
  kind: ChargeKind;
  description: string;
  amountCents: number;
  dueDate: string;
  status: ChargeStatus;
  issueStatus: 'queued' | 'issued' | 'failed';
  issueError: string | null;
  paidAt: string | null;
  paidVia: 'asaas' | 'manual' | null;
  competence: string | null;
}

/** O que o morador vê: 2ª via e Pix, sem dados de outros. */
export interface MyChargeView extends ChargeView {
  invoiceUrl: string | null;
  boletoUrl: string | null;
  barcodeLine: string | null;
  pixPayload: string | null;
}

export interface DelinquencyRow {
  unitId: string;
  unitLabel: string;
  payerName: string;
  charges: number;
  totalCents: number;
  oldestDueDate: string;
  daysOverdue: number;
  bucket: AgingBucket;
}
export interface DelinquencyReport {
  rows: DelinquencyRow[];
  totalCents: number;
  byBucket: { bucket: AgingBucket; units: number; totalCents: number }[];
  /** Inadimplência nunca bloqueia acesso físico, portaria, portas nem avisos urgentes. */
  note: string;
}

export interface FinanceOverview {
  connection: ConnectionView;
  settings: FinanceSettings;
  openCents: number;
  overdueCents: number;
  receivedMonthCents: number;
  pendingFines: number;
}

export interface PendingFine {
  sanctionId: string;
  ticketId: string;
  unitLabel: string;
  amountCents: number;
  decidedAt: string;
  payerName: string | null;
}
