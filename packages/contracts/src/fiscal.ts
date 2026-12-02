import { z } from 'zod';
import { isValidCNPJ, isValidCPF, isValidEmail } from './validators.js';

/**
 * NFS-e da mensalidade da plataforma e comissão de revendedores (fase 2, item 3).
 * Dinheiro em centavos inteiros. O repasse só existe na conta Asaas da SECURITY3C, nunca no adaptador do condomínio.
 */

// ---------- NFS-e ----------

/** ISS em centavos (arredonda a meio para cima). issRateBp em pontos-base (500 = 5%). */
export function computeIss(valueCents: number, issRateBp: number): number {
  return Math.floor((valueCents * issRateBp + 5000) / 10000);
}
export const NFSE_STATUS_LABELS: Record<string, string> = { pending: 'A emitir', scheduled: 'Agendada', authorized: 'Emitida', error: 'Falhou', cancelled: 'Cancelada' };
export const MAX_NFSE_ATTEMPTS = 3;

/** Quando a nota pode ser emitida: no pagamento (padrão) ou já na emissão da fatura. `force` ignora o limite de tentativas (reenvio manual). */
export function nfseEligible(i: { status: string; nfseStatus: string; attempts: number; emitOn: 'issue' | 'payment' }, force = false): boolean {
  const okStatus = i.emitOn === 'issue' ? ['issued', 'overdue', 'paid', 'paid_late'] : ['paid', 'paid_late'];
  if (!okStatus.includes(i.status)) return false;
  if (!['pending', 'scheduled', 'error'].includes(i.nfseStatus)) return false;
  return force || i.attempts < MAX_NFSE_ATTEMPTS;
}

// ---------- Comissão ----------

export const COMMISSION_MAX_BP = 5000; // 50%
/** Repasse mínimo: R$ 50,00. Valores menores acumulam para o mês seguinte. */
export const MIN_PAYOUT_CENTS = 5000;
/** Teto de um repasse: R$ 50.000,00. Acima disso, divida em mais de um. */
export const MAX_PAYOUT_CENTS = 5_000_000;

/** Comissão sobre o valor pago, em centavos (arredonda a meio para cima). */
export function commissionAmount(baseCents: number, bp: number): number {
  return Math.floor((baseCents * bp + 5000) / 10000);
}

export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'email', 'phone', 'random'] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];
export const PIX_KEY_LABELS: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', phone: 'Celular', random: 'Chave aleatória' };

export function validPixKey(type: PixKeyType, key: string): boolean {
  const k = key.trim();
  const digits = k.replace(/\D/g, '');
  switch (type) {
    case 'cpf': return isValidCPF(digits);
    case 'cnpj': return isValidCNPJ(digits);
    case 'email': return isValidEmail(k.toLowerCase());
    case 'phone': return /^\+?55?\d{10,11}$/.test(digits.startsWith('55') ? digits : `55${digits}`) && digits.length >= 10 && digits.length <= 13;
    case 'random': return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
  }
}
/** Chave mascarada para exibição: nunca devolvemos a chave inteira. */
export const maskPixKey = (last4: string): string => `••••${last4}`;

const doc = z.string().refine((v) => { const d = v.replace(/\D/g, ''); return d.length === 11 ? isValidCPF(d) : d.length === 14 ? isValidCNPJ(d) : false; }, 'CPF ou CNPJ inválido').transform((v) => v.replace(/\D/g, ''));
const pixBase = { pixKeyType: z.enum(PIX_KEY_TYPES), pixKey: z.string().trim().min(5).max(100) };
const pixRefine = (v: { pixKeyType: PixKeyType; pixKey: string }, ctx: z.RefinementCtx) => {
  if (!validPixKey(v.pixKeyType, v.pixKey)) ctx.addIssue({ code: 'custom', path: ['pixKey'], message: `Chave Pix inválida para o tipo ${PIX_KEY_LABELS[v.pixKeyType]}` });
};

export const resellerInputSchema = z.object({
  name: z.string().trim().min(3, 'Mínimo de 3 caracteres').max(120),
  document: doc,
  defaultCommissionBp: z.number().int().min(1, 'Informe a comissão').max(COMMISSION_MAX_BP, 'Máximo de 50%'),
  ...pixBase,
}).superRefine(pixRefine);
export const resellerPixSchema = z.object(pixBase).superRefine(pixRefine);
export const resellerLinkSchema = z.object({ tenantId: z.string().uuid(), commissionBp: z.number().int().min(1).max(COMMISSION_MAX_BP).optional() });
export const reasonSchema = z.object({ reason: z.string().trim().min(10, 'Explique (mín. 10 caracteres)').max(300) });
export const transferRequestSchema = z.object({ resellerId: z.string().uuid() });

export const TRANSFER_STATUSES = ['pending_approval', 'processing', 'paid', 'failed', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];
export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = { pending_approval: 'Aguardando aprovação', processing: 'Em processamento', paid: 'Repassado', failed: 'Falhou', cancelled: 'Cancelado' };

/** Soma o que cabe num repasse: só acumulados, com mínimo e teto. */
export function payoutPlan(entries: readonly { id: string; amountCents: number }[]): { ids: string[]; totalCents: number; ok: boolean; reason: string | null } {
  const ids: string[] = [];
  let total = 0;
  for (const e of entries) {
    if (total + e.amountCents > MAX_PAYOUT_CENTS) break;
    ids.push(e.id);
    total += e.amountCents;
  }
  if (total < MIN_PAYOUT_CENTS) return { ids: [], totalCents: total, ok: false, reason: `Valor abaixo do mínimo de repasse (R$ ${(MIN_PAYOUT_CENTS / 100).toFixed(2).replace('.', ',')})` };
  return { ids, totalCents: total, ok: true, reason: null };
}

export interface ResellerView {
  id: string; name: string; document: string; pixKeyType: PixKeyType; pixKeyMasked: string; defaultCommissionBp: number; endedAt: string | null; endedReason: string | null;
  tenants: { linkId: string; tenantId: string; tenantName: string; commissionBp: number; startedOn: string; endedOn: string | null }[];
  accruedCents: number; inTransferCents: number; paidCents: number;
}
export interface TransferView {
  id: string; resellerId: string; resellerName: string; status: TransferStatus; amountCents: number; entriesCount: number; destinationName: string; pixKeyMasked: string;
  requestedAt: string; requestedByName: string | null; approvedAt: string | null; approvedByName: string | null; executedAt: string | null; providerId: string | null; failure: string | null; cancelReason: string | null;
}
