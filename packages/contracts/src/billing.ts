import { z } from 'zod';
import { allocate, cents, type Cents } from './money.js';
import { daysBetween } from './finance.js';
import { isValidCNPJ } from './validators.js';

/**
 * Billing da plataforma (M13, sprint S9): o condomínio (CNPJ) paga a SECURITY3C. Regras puras, dinheiro em centavos inteiros.
 * Inadimplência da plataforma NUNCA bloqueia acesso físico, portaria, portas ou avisos urgentes (invariante 5).
 */

export const CATALOG_KINDS = ['plan', 'addon_fixed', 'addon_metered', 'service_recurring', 'service_one_time', 'equipment_lease'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = {
  plan: 'Plano', addon_fixed: 'Add-on fixo', addon_metered: 'Add-on medido', service_recurring: 'Serviço recorrente', service_one_time: 'Serviço pontual', equipment_lease: 'Locação de equipamento',
};
export const METERS = ['whatsapp_conversation', 'sms', 'email', 'device'] as const;
export type Meter = (typeof METERS)[number];
export const METER_LABELS: Record<Meter, string> = { whatsapp_conversation: 'Conversas de WhatsApp', sms: 'SMS', email: 'E-mails', device: 'Dispositivos' };

export const SUBSCRIPTION_STATUSES = ['trial', 'active', 'past_due', 'restricted', 'suspended', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trial: 'Período de testes', active: 'Ativa', past_due: 'Em atraso', restricted: 'Restrita', suspended: 'Suspensa', cancelled: 'Cancelada',
};
export const INVOICE_STATUSES = ['draft', 'issued', 'paid', 'overdue', 'paid_late', 'cancelled', 'credited'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Rascunho', issued: 'Emitida', paid: 'Paga', overdue: 'Em atraso', paid_late: 'Paga com atraso', cancelled: 'Cancelada', credited: 'Creditada',
};

export const TRIAL_MAX_DAYS = 30;
/** Tolerância de unidades ativas acima das contratadas antes de alertar o comercial (em pontos-base). */
export const UNITS_TOLERANCE_BP = 500;

/** Item do catálogo copiado para dentro do contrato (o contrato não muda se o catálogo mudar). */
export interface ContractItem {
  code: string;
  kind: CatalogKind;
  name: string;
  unitPriceCents: number;
  floorCents: number;
  includedQty: number;
  overageCents: number;
  entitlements: string[];
  meter?: Meter | null;
  /** Serviço pontual parcelado. */
  installments?: number;
  qty?: number;
}

export interface InvoiceLine { code: string; label: string; kind: CatalogKind | 'discount' | 'adjustment'; qty: number; unitCents: number; totalCents: number }
export interface InvoiceCalc { lines: InvoiceLine[]; totalCents: Cents; billedUnits: number; unitsAlert: boolean }

export interface InvoiceInput {
  items: ContractItem[];
  contractedUnits: number;
  activeUnits: number;
  discountBp: number;
  /** Consumo do ciclo anterior por medidor. */
  usage: Partial<Record<Meter, number>>;
  /** Número da parcela (1..n) por código de serviço pontual; ausente = ainda não cobrar. */
  oneTimeInstallment?: Record<string, number>;
  /** Fração do ciclo (ex.: pró-rata do primeiro ciclo), em pontos-base; padrão 10000. */
  cycleFractionBp?: number;
}

const pct = (n: number, bp: number): number => Number((BigInt(n) * BigInt(bp)) / 10000n);

export function computeInvoice(inp: InvoiceInput): InvoiceCalc {
  if (!Number.isInteger(inp.contractedUnits) || inp.contractedUnits < 1) throw new RangeError('Unidades contratadas inválidas');
  if (inp.discountBp < 0 || inp.discountBp > 10000) throw new RangeError('Desconto inválido');
  const billedUnits = Math.max(inp.contractedUnits, inp.activeUnits);
  const unitsAlert = inp.activeUnits > inp.contractedUnits + pct(inp.contractedUnits, UNITS_TOLERANCE_BP);
  const frac = inp.cycleFractionBp ?? 10000;
  const lines: InvoiceLine[] = [];
  const planCount = inp.items.filter((i) => i.kind === 'plan').length;
  if (planCount !== 1) throw new RangeError('O contrato precisa de exatamente um plano');

  for (const it of inp.items) {
    switch (it.kind) {
      case 'plan': {
        const perUnit = it.unitPriceCents * billedUnits;
        const total = Math.max(it.floorCents, perUnit);
        lines.push({ code: it.code, label: `${it.name} (${billedUnits} unidades${total === it.floorCents && perUnit < it.floorCents ? ', mínimo do plano' : ''})`, kind: 'plan', qty: billedUnits, unitCents: it.unitPriceCents, totalCents: pct(total, frac) });
        break;
      }
      case 'addon_fixed':
      case 'service_recurring':
      case 'equipment_lease': {
        const qty = it.qty ?? 1;
        lines.push({ code: it.code, label: it.name, kind: it.kind, qty, unitCents: it.unitPriceCents, totalCents: pct(it.unitPriceCents * qty, frac) });
        break;
      }
      case 'addon_metered': {
        const used = it.meter ? (inp.usage[it.meter] ?? 0) : 0;
        const over = Math.max(0, used - it.includedQty);
        if (it.unitPriceCents > 0) lines.push({ code: it.code, label: `${it.name} (franquia)`, kind: it.kind, qty: 1, unitCents: it.unitPriceCents, totalCents: pct(it.unitPriceCents, frac) });
        if (over > 0 && it.overageCents > 0) lines.push({ code: `${it.code}_excedente`, label: `${it.name}: ${over} acima da franquia de ${it.includedQty}`, kind: it.kind, qty: over, unitCents: it.overageCents, totalCents: over * it.overageCents });
        break;
      }
      case 'service_one_time': {
        const n = inp.oneTimeInstallment?.[it.code];
        if (!n) break;
        const k = it.installments ?? 1;
        if (n < 1 || n > k) throw new RangeError('Parcela fora do intervalo');
        const parts = allocate(cents(it.unitPriceCents * (it.qty ?? 1)), Array.from({ length: k }, () => 1));
        lines.push({ code: it.code, label: k > 1 ? `${it.name} (parcela ${n}/${k})` : it.name, kind: it.kind, qty: 1, unitCents: parts[n - 1] as number, totalCents: parts[n - 1] as number });
        break;
      }
    }
  }
  if (inp.discountBp > 0) {
    const base = lines.filter((l) => l.kind !== 'service_one_time').reduce((a, l) => a + l.totalCents, 0);
    const d = pct(base, inp.discountBp);
    if (d > 0) lines.push({ code: 'discount', label: `Desconto comercial (${(inp.discountBp / 100).toFixed(2).replace('.', ',')}%)`, kind: 'discount', qty: 1, unitCents: -d, totalCents: -d });
  }
  const total = lines.reduce((a, l) => a + l.totalCents, 0);
  return { lines, totalCents: cents(total), billedUnits, unitsAlert };
}

/** Pró-rata de um upgrade no meio do ciclo: diferença mensal × dias restantes / dias do ciclo (arredondado para baixo). */
export function prorata(monthlyDiffCents: number, daysRemaining: number, daysInCycle: number): Cents {
  if (daysInCycle < 1 || daysRemaining < 0 || daysRemaining > daysInCycle) throw new RangeError('Dias inválidos');
  if (monthlyDiffCents <= 0) return cents(0);
  return cents(Number((BigInt(monthlyDiffCents) * BigInt(daysRemaining)) / BigInt(daysInCycle)));
}

/** Direitos (módulos e canais) derivados do contrato: união dos itens, ordenada e sem repetição. */
export function entitlementsFor(items: readonly Pick<ContractItem, 'entitlements'>[]): string[] {
  return [...new Set(items.flatMap((i) => i.entitlements))].sort();
}

export interface DunningPolicy { pastDueDays: number; restrictedDays: number; suspendedDays: number }
export const DEFAULT_DUNNING: DunningPolicy = { pastDueDays: 15, restrictedDays: 30, suspendedDays: 60 };

/** Status pela maior fatura em atraso (em dias). Carência concedida pelo superadmin segura em `past_due` no máximo. */
export function subscriptionStatusFor(daysOverdue: number, policy: DunningPolicy, opts: { graceActive?: boolean } = {}): SubscriptionStatus {
  let s: SubscriptionStatus = 'active';
  if (daysOverdue >= policy.suspendedDays) s = 'suspended';
  else if (daysOverdue >= policy.restrictedDays) s = 'restricted';
  else if (daysOverdue >= policy.pastDueDays) s = 'past_due';
  if (opts.graceActive && (s === 'restricted' || s === 'suspended')) return 'past_due';
  return s;
}

export function daysOverdue(dueDate: string, today: string): number {
  return Math.max(0, daysBetween(dueDate, today));
}

/** Operações de gestão por situação da assinatura. Acesso físico/portaria/avisos urgentes ficam sempre liberados. */
export function billingAllows(status: SubscriptionStatus, action: 'manage_write' | 'new_period' | 'read' | 'regularize' | 'export' | 'physical_access' | 'urgent_notice' | 'portaria'): boolean {
  if (action === 'physical_access' || action === 'urgent_notice' || action === 'portaria' || action === 'regularize' || action === 'export') return true;
  if (action === 'read') return true;
  return status === 'trial' || status === 'active' || status === 'past_due';
}

// ---------- Schemas ----------

const codeSchema = z.string().regex(/^[a-z0-9_]{2,40}$/, 'Use letras minúsculas, números e _');
const centsSchema = z.number().int().min(0).max(100_000_000_00);

export const catalogItemInputSchema = z
  .object({
    code: codeSchema,
    kind: z.enum(CATALOG_KINDS),
    name: z.string().trim().min(3).max(120),
    unitPriceCents: centsSchema,
    floorCents: centsSchema.default(0),
    includedQty: z.number().int().min(0).max(1_000_000).default(0),
    overageCents: centsSchema.default(0),
    meter: z.enum(METERS).nullish(),
    entitlements: z.array(z.string().regex(/^[a-z0-9_.]{2,40}$/)).max(30).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== 'plan' && v.floorCents > 0) ctx.addIssue({ code: 'custom', path: ['floorCents'], message: 'Só o plano tem valor mínimo' });
    if (v.kind === 'addon_metered' && !v.meter) ctx.addIssue({ code: 'custom', path: ['meter'], message: 'Escolha o medidor' });
    if (v.kind !== 'addon_metered' && (v.includedQty > 0 || v.overageCents > 0)) ctx.addIssue({ code: 'custom', path: ['includedQty'], message: 'Franquia e excedente só em add-on medido' });
  });
export type CatalogItemInput = z.infer<typeof catalogItemInputSchema>;

export const contractInputSchema = z
  .object({
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    unitsContracted: z.number().int().min(1).max(100_000),
    discountBp: z.number().int().min(0).max(10000).default(0),
    loyaltyMonths: z.number().int().min(0).max(60).default(0),
    billingDay: z.number().int().min(1).max(28).default(10),
    /** Só vale no primeiro contrato do condomínio. */
    trialDays: z.number().int().min(0).max(TRIAL_MAX_DAYS).default(0),
    pastDueDays: z.number().int().min(1).max(365).default(15),
    restrictedDays: z.number().int().min(2).max(365).default(30),
    suspendedDays: z.number().int().min(3).max(730).default(60),
    items: z.array(z.object({ code: codeSchema, qty: z.number().int().min(1).max(10_000).default(1), installments: z.number().int().min(1).max(24).optional() })).min(1).max(40),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (!(v.pastDueDays < v.restrictedDays && v.restrictedDays < v.suspendedDays)) ctx.addIssue({ code: 'custom', path: ['restrictedDays'], message: 'Os prazos precisam crescer: atraso < restrição < suspensão' });
    const codes = v.items.map((i) => i.code);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Item repetido no contrato' });
  });
export type ContractInput = z.infer<typeof contractInputSchema>;

export const graceInputSchema = z.object({ until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().min(10).max(300) });
export const cancelInputSchema = z.object({ reason: z.string().trim().min(10).max(300) });

export const platformAsaasConfigSchema = z.object({
  environment: z.enum(['mock', 'sandbox', 'production']),
  apiKey: z.string().trim().min(8).max(300),
  accountCnpj: z.string().refine((v) => isValidCNPJ(v.replace(/\D/g, '')), 'CNPJ inválido').transform((v) => v.replace(/\D/g, '')),
  nfse: z.object({ serviceCode: z.string().trim().max(20).optional(), issRateBp: z.number().int().min(0).max(1000).optional(), emitOn: z.enum(['issue', 'payment']).default('payment') }).default({ emitOn: 'payment' }),
});

export const usageEventSchema = z.object({ eventId: z.string().min(3).max(120), meter: z.enum(METERS), quantity: z.number().int().min(1).max(1_000_000), at: z.string().optional() });

export interface ContractView {
  version: number; current: boolean; startsOn: string; unitsContracted: number; discountBp: number; loyaltyMonths: number; billingDay: number;
  pastDueDays: number; restrictedDays: number; suspendedDays: number; items: ContractItem[]; note: string | null; createdAt: string; acceptedAt: string | null; acceptedByName: string | null;
}
export interface InvoiceView {
  id: string; tenantId: string; tenantName?: string; kind: 'monthly' | 'complement'; cycle: string; dueDate: string; status: InvoiceStatus; totalCents: number; lines: InvoiceLine[];
  invoiceUrl: string | null; bankSlipUrl: string | null; barcodeLine: string | null; pixPayload: string | null; paidAt: string | null; nfseStatus: string; nfseNumber: string | null; nfsePdfUrl: string | null; nfseError: string | null; issueError: string | null; cancelReason: string | null;
}
export interface SubscriptionView {
  status: SubscriptionStatus; trialEndsOn: string | null; graceUntil: string | null; graceReason: string | null; contract: ContractView | null; entitlements: string[]; activeUnits: number; unitsAlert: boolean;
  daysOverdue: number; nextCycle: string | null;
}
