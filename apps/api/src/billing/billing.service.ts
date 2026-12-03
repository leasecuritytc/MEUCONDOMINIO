import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import {
  computeInvoice,
  daysOverdue,
  DEFAULT_DUNNING,
  entitlementsFor,
  prorata,
  subscriptionStatusFor,
  UNITS_TOLERANCE_BP,
  webhookPayloadSchema,
  type CatalogItemInput,
  type ContractInput,
  type ContractItem,
  type ContractView,
  type InvoiceLine,
  type InvoiceView,
  type Meter,
  type SubscriptionStatus,
  type SubscriptionView,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { decryptPII, encryptPII } from '../common/pii';
import { DbService } from '../db/db.service';
import { HttpAsaas } from '../finance/asaas.http';
import { MockAsaas } from '../finance/asaas.mock';
import { AsaasError, type AsaasPort } from '../finance/asaas.port';
import { mapPgError } from '../registry/registry.service';
import { CommissionsService } from './commissions.service';
import { NfseService } from './nfse.service';
import type { RequestContext } from '../tenancy/request-context';

const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const notFound = (message: string) => new NotFoundException({ code: 'NOT_FOUND', message });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const cycleOf = (date: string) => date.slice(0, 7);
const prevCycle = (c: string) => {
  const [y, m] = c.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const daysInMonth = (c: string) => {
  const [y, m] = c.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Quem age: o superadmin (ou o sistema, no webhook). */
export interface Actor { userId: string | null; ip: string; userAgent: string; sessionId: string | null }

const eventSchema = webhookPayloadSchema;

interface ContractRow {
  version: number; current: boolean; starts_on: string; units_contracted: number; discount_bp: number; loyalty_months: number; billing_day: number;
  past_due_days: number; restricted_days: number; suspended_days: number; items: ContractItem[]; note: string | null; created_at: Date; accepted_at: Date | null; accepted_name: string | null;
}
const CONTRACT_SELECT = `SELECT c.version, c.current, c.starts_on::text, c.units_contracted, c.discount_bp, c.loyalty_months, c.billing_day, c.past_due_days, c.restricted_days, c.suspended_days,
  c.items, c.note, c.created_at, c.accepted_at, u.display_name AS accepted_name FROM app.contracts c LEFT JOIN app.users u ON u.id = c.accepted_by`;
const toContract = (r: ContractRow): ContractView => ({
  version: r.version, current: r.current, startsOn: r.starts_on, unitsContracted: r.units_contracted, discountBp: r.discount_bp, loyaltyMonths: r.loyalty_months, billingDay: r.billing_day,
  pastDueDays: r.past_due_days, restrictedDays: r.restricted_days, suspendedDays: r.suspended_days, items: r.items, note: r.note, createdAt: r.created_at.toISOString(),
  acceptedAt: r.accepted_at?.toISOString() ?? null, acceptedByName: r.accepted_name,
});

interface InvRow {
  id: string; tenant_id: string; tenant_name: string | null; kind: 'monthly' | 'complement'; cycle: string; due_date: string; status: InvoiceView['status']; total_cents: string; lines: InvoiceLine[];
  invoice_url: string | null; bank_slip_url: string | null; barcode_line: string | null; pix_payload: string | null; paid_at: Date | null; nfse_status: string; nfse_number: string | null; nfse_pdf_url: string | null; nfse_error: string | null; issue_error: string | null; cancel_reason: string | null;
}
const INV_SELECT = `SELECT i.id, i.tenant_id, t.legal_name AS tenant_name, i.kind, i.cycle, i.due_date::text, i.status, i.total_cents::text, i.lines, i.invoice_url, i.bank_slip_url, i.barcode_line, i.pix_payload,
  i.paid_at, i.nfse_status, i.nfse_number, i.nfse_pdf_url, i.nfse_error, i.issue_error, i.cancel_reason FROM app.platform_invoices i JOIN app.tenants t ON t.id = i.tenant_id`;
const toInvoice = (r: InvRow, today = todayBR(), withTenant = false): InvoiceView => ({
  id: r.id, tenantId: r.tenant_id, ...(withTenant ? { tenantName: r.tenant_name ?? '' } : {}), kind: r.kind, cycle: r.cycle, dueDate: r.due_date,
  status: r.status === 'issued' && r.due_date < today ? 'overdue' : r.status, totalCents: Number(r.total_cents), lines: r.lines, invoiceUrl: r.invoice_url, bankSlipUrl: r.bank_slip_url,
  barcodeLine: r.barcode_line, pixPayload: r.pix_payload, paidAt: r.paid_at?.toISOString() ?? null, nfseStatus: r.nfse_status, nfseNumber: r.nfse_number, nfsePdfUrl: r.nfse_pdf_url, nfseError: r.nfse_error, issueError: r.issue_error, cancelReason: r.cancel_reason,
});

@Injectable()
export class BillingService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly nfse: NfseService,
    private readonly commissions: CommissionsService,
  ) {}

  private async plat<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withPlatform(fn);
    } catch (err) {
      mapPgError(err);
    }
  }
  private log(tx: pg.PoolClient, a: Actor, tenantId: string | null, action: string, type: string, id: string | null, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, { userId: a.userId, roles: a.userId ? ['platform_admin'] : [], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId, tenantId }, { action, resource: { type, id }, outcome: 'success', diff });
  }

  // ---------- Conta Asaas da SECURITY3C ----------

  private adapter(env: 'mock' | 'sandbox' | 'production', apiKey: string): AsaasPort {
    if (env === 'mock') {
      if (process.env.NODE_ENV === 'production') throw invalid('O modo de teste não existe em produção');
      return new MockAsaas(apiKey);
    }
    return new HttpAsaas(env, apiKey);
  }
  private async platformApi(tx: pg.PoolClient): Promise<AsaasPort> {
    const c = (await tx.query<{ environment: 'mock' | 'sandbox' | 'production'; api_key_enc: string }>(`SELECT environment, api_key_enc FROM app.platform_asaas_config`)).rows[0];
    if (!c) throw conflict('Configure a conta Asaas da SECURITY3C antes de emitir faturas');
    return this.adapter(c.environment, decryptPII(c.api_key_enc));
  }

  async asaasConfig() {
    return this.plat(async (tx) => {
      const c = (await tx.query(`SELECT environment, api_key_last4, account_cnpj, nfse, updated_at FROM app.platform_asaas_config`)).rows[0];
      return c ? { configured: true, environment: c.environment, keyLast4: c.api_key_last4, accountCnpj: c.account_cnpj, nfse: c.nfse, updatedAt: c.updated_at.toISOString() } : { configured: false };
    });
  }

  async saveAsaasConfig(a: Actor, input: { environment: 'mock' | 'sandbox' | 'production'; apiKey: string; accountCnpj: string; nfse: Record<string, unknown> }) {
    const api = this.adapter(input.environment, input.apiKey);
    let cnpj: string;
    try {
      cnpj = (await api.validate()).cnpj;
    } catch (e) {
      throw invalid(e instanceof AsaasError ? e.message : 'Não foi possível validar a chave');
    }
    if (cnpj !== input.accountCnpj) throw invalid('A chave pertence a outro CNPJ');
    const token = randomBytes(24).toString('hex');
    const base = process.env.API_PUBLIC_URL?.replace(/\/$/, '');
    const webhookUrl = base ? `${base}/webhooks/asaas-plataforma` : null;
    if (webhookUrl && input.environment !== 'mock') {
      try {
        await api.registerWebhook(webhookUrl, token);
      } catch (e) {
        throw invalid(e instanceof AsaasError ? `Webhook: ${e.message}` : 'Não foi possível registrar o webhook no Asaas');
      }
    }
    await this.plat(async (tx) => {
      await tx.query(
        `INSERT INTO app.platform_asaas_config (id, environment, api_key_enc, api_key_last4, webhook_token_hash, account_cnpj, nfse, updated_by, updated_at)
         VALUES (true,$1,$2,$3,$4,$5,$6,$7,now())
         ON CONFLICT (id) DO UPDATE SET environment=$1, api_key_enc=$2, api_key_last4=$3, webhook_token_hash=$4, account_cnpj=$5, nfse=$6, updated_by=$7, updated_at=now()`,
        [input.environment, encryptPII(input.apiKey), input.apiKey.slice(-4), sha(token), cnpj, JSON.stringify(input.nfse), a.userId],
      );
      await this.log(tx, a, null, 'platform.billing.asaas_config', 'platform_asaas_config', null, { after: { environment: input.environment, accountCnpj: cnpj, keyLast4: input.apiKey.slice(-4) } });
    });
    return { webhookUrl, webhookToken: input.environment === 'mock' ? token : undefined };
  }

  // ---------- Catálogo ----------

  async catalog() {
    return this.plat(async (tx) => {
      const { rows } = await tx.query(`SELECT code, kind, name, unit_price_cents::text, floor_cents::text, included_qty, overage_cents::text, entitlements, retired_at, retire_reason FROM app.catalog_items ORDER BY kind, name`);
      return rows.map((r) => ({ code: r.code, kind: r.kind, name: r.name, unitPriceCents: Number(r.unit_price_cents), floorCents: Number(r.floor_cents), includedQty: r.included_qty, overageCents: Number(r.overage_cents), entitlements: r.entitlements, retired: !!r.retired_at, retireReason: r.retire_reason }));
    });
  }

  async createCatalogItem(a: Actor, i: CatalogItemInput) {
    return this.plat(async (tx) => {
      const r = await tx.query(
        `INSERT INTO app.catalog_items (code, kind, name, unit_price_cents, floor_cents, included_qty, overage_cents, entitlements) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (code) DO NOTHING RETURNING id`,
        [i.code, i.kind, i.name, i.unitPriceCents, i.floorCents, i.includedQty, i.overageCents, i.entitlements],
      );
      if (!r.rowCount) throw conflict('Já existe um item com este código');
      if (i.meter) await tx.query(`UPDATE app.catalog_items SET entitlements = entitlements || $2::text[] WHERE code=$1 AND NOT (entitlements @> $2::text[])`, [i.code, [`meter.${i.meter}`]]);
      await this.log(tx, a, null, 'platform.billing.catalog.create', 'catalog_item', r.rows[0].id, { after: i as unknown as Record<string, unknown> });
      return { id: r.rows[0].id as string };
    });
  }

  async retireCatalogItem(a: Actor, code: string, reason: string) {
    await this.plat(async (tx) => {
      const r = await tx.query(`UPDATE app.catalog_items SET retired_at=now(), retire_reason=$2 WHERE code=$1 AND retired_at IS NULL RETURNING id`, [code, reason]);
      if (!r.rowCount) throw notFound('Item não encontrado ou já encerrado');
      await this.log(tx, a, null, 'platform.billing.catalog.retire', 'catalog_item', r.rows[0].id, { after: { code, reason } });
    });
  }

  // ---------- Contratos ----------

  private async currentContract(tx: pg.PoolClient, tenantId: string): Promise<ContractView | null> {
    const r = (await tx.query<ContractRow>(`${CONTRACT_SELECT} WHERE c.tenant_id=$1 AND c.current`, [tenantId])).rows[0];
    return r ? toContract(r) : null;
  }

  async contractHistory(tenantId: string): Promise<ContractView[]> {
    return this.plat(async (tx) => (await tx.query<ContractRow>(`${CONTRACT_SELECT} WHERE c.tenant_id=$1 ORDER BY c.version DESC`, [tenantId])).rows.map(toContract));
  }

  private monthly(c: ContractView | { items: ContractItem[]; unitsContracted: number; discountBp: number }): number {
    return computeInvoice({ items: c.items, contractedUnits: c.unitsContracted, activeUnits: c.unitsContracted, discountBp: c.discountBp, usage: {} }).totalCents;
  }

  /** Nova versão do contrato (a anterior fica imutável). Upgrade no meio do ciclo gera fatura complementar pró-rata. */
  async newContract(a: Actor, tenantId: string, input: ContractInput): Promise<{ version: number; complementInvoiceId: string | null }> {
    const today = todayBR();
    const out = await this.plat(async (tx) => {
      const t = (await tx.query<{ id: string }>(`SELECT id FROM app.tenants WHERE id=$1 FOR UPDATE`, [tenantId])).rows[0];
      if (!t) throw notFound('Condomínio não encontrado');
      const codes = input.items.map((i) => i.code);
      const cat = (await tx.query(`SELECT code, kind, name, unit_price_cents::text, floor_cents::text, included_qty, overage_cents::text, entitlements, retired_at, entitlements FROM app.catalog_items WHERE code = ANY($1)`, [codes])).rows;
      const items: ContractItem[] = [];
      for (const it of input.items) {
        const c = cat.find((x) => x.code === it.code);
        if (!c) throw invalid(`Item “${it.code}” não existe no catálogo`);
        if (c.retired_at) throw invalid(`O item “${c.name}” foi encerrado no catálogo`);
        const meter = (c.entitlements as string[]).find((e) => e.startsWith('meter.'))?.slice(6) as Meter | undefined;
        items.push({ code: c.code, kind: c.kind, name: c.name, unitPriceCents: Number(c.unit_price_cents), floorCents: Number(c.floor_cents), includedQty: c.included_qty, overageCents: Number(c.overage_cents), entitlements: (c.entitlements as string[]).filter((e) => !e.startsWith('meter.')), meter: meter ?? null, qty: it.qty, ...(it.installments ? { installments: it.installments } : {}) });
      }
      if (items.filter((i) => i.kind === 'plan').length !== 1) throw invalid('Escolha exatamente um plano');
      const prev = await this.currentContract(tx, tenantId);
      const version = (prev?.version ?? 0) + 1;
      if (prev) await tx.query(`UPDATE app.contracts SET current=false WHERE tenant_id=$1 AND current`, [tenantId]);
      await tx.query(
        `INSERT INTO app.contracts (tenant_id, version, current, starts_on, units_contracted, discount_bp, loyalty_months, billing_day, past_due_days, restricted_days, suspended_days, items, note, created_by)
         VALUES ($1,$2,true,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [tenantId, version, input.startsOn, input.unitsContracted, input.discountBp, input.loyaltyMonths, input.billingDay, input.pastDueDays, input.restrictedDays, input.suspendedDays, JSON.stringify(items), input.note ?? null, a.userId],
      );
      await tx.query(`UPDATE app.tenants SET contracted_units=$2 WHERE id=$1`, [tenantId, input.unitsContracted]);
      if (!prev) {
        const trial = input.trialDays > 0;
        await tx.query(`INSERT INTO app.subscriptions (tenant_id, status, trial_ends_on) VALUES ($1,$2,$3) ON CONFLICT (tenant_id) DO NOTHING`, [tenantId, trial ? 'trial' : 'active', trial ? addDays(today, input.trialDays) : null]);
      }
      await this.log(tx, a, tenantId, 'platform.billing.contract.create', 'contract', null, { before: prev ? { version: prev.version, unitsContracted: prev.unitsContracted } : undefined, after: { version, unitsContracted: input.unitsContracted, items: codes, discountBp: input.discountBp } });

      // Upgrade no meio do ciclo: cobra a diferença proporcional aos dias restantes (downgrade vale no próximo ciclo).
      let complementInvoiceId: string | null = null;
      if (prev) {
        const cycle = cycleOf(today);
        const live = (await tx.query(`SELECT id FROM app.platform_invoices WHERE tenant_id=$1 AND cycle=$2 AND kind='monthly' AND status NOT IN ('cancelled','credited')`, [tenantId, cycle])).rows[0];
        const diff = this.monthly({ items, unitsContracted: input.unitsContracted, discountBp: input.discountBp }) - this.monthly(prev);
        if (live && diff > 0) {
          const dim = daysInMonth(cycle);
          const remaining = dim - Number(today.slice(8)) + 1;
          const v = prorata(diff, remaining, dim);
          if (v > 0) {
            const lines: InvoiceLine[] = [{ code: 'upgrade', label: `Ajuste de contrato (versão ${version}), ${remaining} de ${dim} dias`, kind: 'adjustment', qty: 1, unitCents: v, totalCents: v }];
            const ref = `plat:${tenantId}:${cycle}:complement:v${version}`;
            const r = await tx.query(`INSERT INTO app.platform_invoices (tenant_id, kind, cycle, contract_version, due_date, lines, total_cents, external_reference, created_by) VALUES ($1,'complement',$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [tenantId, cycle, version, addDays(today, 5), JSON.stringify(lines), v, ref, a.userId]);
            complementInvoiceId = r.rows[0].id;
            await this.log(tx, a, tenantId, 'platform.billing.invoice.create', 'platform_invoice', complementInvoiceId, { after: { kind: 'complement', totalCents: v } });
          }
        }
      }
      return { version, complementInvoiceId };
    });
    if (out.complementInvoiceId) await this.issue(a, out.complementInvoiceId).catch(() => undefined);
    return out;
  }

  async acceptContract(ctx: RequestContext): Promise<void> {
    try {
      await this.db.withTenant(ctx, async (tx) => {
        const r = await tx.query(`UPDATE app.contracts SET accepted_by=$2, accepted_at=now() WHERE tenant_id=$1 AND current AND accepted_at IS NULL RETURNING version`, [ctx.tenantId, ctx.userId]);
        if (!r.rowCount) throw conflict('Não há contrato vigente pendente de aceite');
        await this.audit.record(tx, ctx, { action: 'subscription.contract.accept', resource: { type: 'contract', id: null }, outcome: 'success', diff: { after: { version: r.rows[0].version } } });
      });
    } catch (err) {
      mapPgError(err);
    }
  }

  // ---------- Assinatura ----------

  async activeUnits(tx: pg.PoolClient, tenantId: string): Promise<number> {
    return Number((await tx.query(`SELECT count(*)::int AS n FROM app.units WHERE tenant_id=$1 AND ended_at IS NULL`, [tenantId])).rows[0].n);
  }

  /** Reavalia a inadimplência de um condomínio: atrasa faturas vencidas, ajusta o status e encerra o teste. Idempotente. */
  async evaluate(tx: pg.PoolClient, tenantId: string, a: Actor): Promise<SubscriptionStatus | null> {
    const today = todayBR();
    const sub = (await tx.query<{ status: SubscriptionStatus; trial_ends_on: string | null; grace_until: string | null }>(`SELECT status, trial_ends_on::text, grace_until::text FROM app.subscriptions WHERE tenant_id=$1 FOR UPDATE`, [tenantId])).rows[0];
    if (!sub || sub.status === 'cancelled') return sub?.status ?? null;
    await tx.query(`UPDATE app.platform_invoices SET status='overdue', updated_at=now() WHERE tenant_id=$1 AND status='issued' AND due_date < $2::date`, [tenantId, today]);
    let next: SubscriptionStatus = sub.status;
    if (sub.status === 'trial') {
      if (sub.trial_ends_on && sub.trial_ends_on <= today) next = 'active';
    } else {
      const pol = (await tx.query(`SELECT past_due_days, restricted_days, suspended_days FROM app.contracts WHERE tenant_id=$1 AND current`, [tenantId])).rows[0];
      const oldest = (await tx.query<{ d: string | null }>(`SELECT min(due_date)::text AS d FROM app.platform_invoices WHERE tenant_id=$1 AND status IN ('issued','overdue') AND due_date < $2::date`, [tenantId, today])).rows[0]?.d ?? null;
      const days = oldest ? daysOverdue(oldest, today) : 0;
      next = subscriptionStatusFor(days, pol ? { pastDueDays: pol.past_due_days, restrictedDays: pol.restricted_days, suspendedDays: pol.suspended_days } : DEFAULT_DUNNING, { graceActive: !!sub.grace_until && sub.grace_until >= today });
    }
    if (next !== sub.status) {
      await tx.query(`UPDATE app.subscriptions SET status=$2, status_changed_at=now(), updated_at=now() WHERE tenant_id=$1`, [tenantId, next]);
      await this.log(tx, a, tenantId, 'platform.billing.subscription.status', 'subscription', tenantId, { before: { status: sub.status }, after: { status: next } });
    }
    return next;
  }

  /** Visão do síndico. Reavalia antes de responder (sem tarefa agendada na fase 1). */
  async mySubscription(ctx: RequestContext): Promise<SubscriptionView | null> {
    const sys: Actor = { userId: null, ip: '', userAgent: 'billing-evaluate', sessionId: null };
    return this.plat(async (tx) => {
      await this.evaluate(tx, ctx.tenantId, sys);
      const s = (await tx.query(`SELECT status, trial_ends_on::text, grace_until::text, grace_reason FROM app.subscriptions WHERE tenant_id=$1`, [ctx.tenantId])).rows[0];
      if (!s) return null;
      const contract = await this.currentContract(tx, ctx.tenantId);
      const active = await this.activeUnits(tx, ctx.tenantId);
      const oldest = (await tx.query<{ d: string | null }>(`SELECT min(due_date)::text AS d FROM app.platform_invoices WHERE tenant_id=$1 AND status IN ('issued','overdue') AND due_date < $2::date`, [ctx.tenantId, todayBR()])).rows[0]?.d ?? null;
      const tol = contract ? Math.floor((contract.unitsContracted * UNITS_TOLERANCE_BP) / 10000) : 0;
      return {
        status: s.status, trialEndsOn: s.trial_ends_on, graceUntil: s.grace_until, graceReason: s.grace_reason, contract, entitlements: contract ? entitlementsFor(contract.items) : [],
        activeUnits: active, unitsAlert: !!contract && active > contract.unitsContracted + tol, daysOverdue: oldest ? daysOverdue(oldest, todayBR()) : 0, nextCycle: null,
      };
    });
  }

  async myInvoices(ctx: RequestContext): Promise<InvoiceView[]> {
    try {
      return await this.db.withTenant(ctx, async (tx) => (await tx.query<InvRow>(`${INV_SELECT} WHERE i.tenant_id=$1 ORDER BY i.cycle DESC, i.created_at DESC LIMIT 60`, [ctx.tenantId])).rows.map((r) => ({ ...toInvoice(r), nfseError: null })));
    } catch (err) {
      mapPgError(err);
    }
  }

  async grantGrace(a: Actor, tenantId: string, until: string, reason: string) {
    await this.plat(async (tx) => {
      if (until < todayBR() || until > addDays(todayBR(), 90)) throw invalid('A carência vai de hoje a 90 dias');
      const r = await tx.query(`UPDATE app.subscriptions SET grace_until=$2, grace_reason=$3, updated_at=now() WHERE tenant_id=$1 AND status <> 'cancelled' RETURNING status`, [tenantId, until, reason]);
      if (!r.rowCount) throw notFound('Assinatura não encontrada');
      await this.log(tx, a, tenantId, 'platform.billing.grace', 'subscription', tenantId, { after: { until, reason } });
      await this.evaluate(tx, tenantId, a);
    });
  }

  async cancelSubscription(a: Actor, tenantId: string, reason: string) {
    await this.plat(async (tx) => {
      const r = await tx.query(`UPDATE app.subscriptions SET status='cancelled', cancel_reason=$2, status_changed_at=now(), updated_at=now() WHERE tenant_id=$1 AND status <> 'cancelled' RETURNING tenant_id`, [tenantId, reason]);
      if (!r.rowCount) throw notFound('Assinatura não encontrada ou já cancelada');
      await this.log(tx, a, tenantId, 'platform.billing.subscription.cancel', 'subscription', tenantId, { after: { reason } });
    });
  }

  // ---------- Faturas ----------

  /** Gera (e emite) as faturas do ciclo YYYY-MM para quem tem contrato vigente e não está em teste ou cancelado. Idempotente. */
  async runCycle(a: Actor, cycle: string): Promise<{ created: number; skipped: number; issued: number; failed: number }> {
    const created: string[] = [];
    let skipped = 0;
    await this.plat(async (tx) => {
      const { rows: tenants } = await tx.query<{ tenant_id: string }>(`SELECT s.tenant_id FROM app.subscriptions s WHERE s.status IN ('active','past_due','restricted','suspended') ORDER BY s.tenant_id`);
      for (const { tenant_id: tenantId } of tenants) {
        const c = (await tx.query<ContractRow & { items: ContractItem[] }>(`${CONTRACT_SELECT} WHERE c.tenant_id=$1 AND c.current`, [tenantId])).rows[0];
        if (!c) { skipped++; continue; }
        const contract = toContract(c);
        if (contract.startsOn > `${cycle}-28`) { skipped++; continue; }
        const exists = await tx.query(`SELECT 1 FROM app.platform_invoices WHERE tenant_id=$1 AND cycle=$2 AND kind='monthly' AND status NOT IN ('cancelled','credited')`, [tenantId, cycle]);
        if (exists.rowCount) { skipped++; continue; }
        const usageRows = (await tx.query<{ meter: Meter; quantity: string }>(`SELECT meter, quantity::text FROM app.usage_counters WHERE tenant_id=$1 AND cycle=$2`, [tenantId, prevCycle(cycle)])).rows;
        const usage: Partial<Record<Meter, number>> = {};
        for (const u of usageRows) usage[u.meter] = Number(u.quantity);
        const oneTime: Record<string, number> = {};
        for (const it of contract.items.filter((i) => i.kind === 'service_one_time')) {
          const done = Number((await tx.query(`SELECT count(*)::int AS n FROM app.platform_invoices WHERE tenant_id=$1 AND status NOT IN ('cancelled','credited') AND lines @> $2::jsonb`, [tenantId, JSON.stringify([{ code: it.code }])])).rows[0].n);
          if (done < (it.installments ?? 1)) oneTime[it.code] = done + 1;
        }
        const calc = computeInvoice({ items: contract.items, contractedUnits: contract.unitsContracted, activeUnits: await this.activeUnits(tx, tenantId), discountBp: contract.discountBp, usage, oneTimeInstallment: oneTime });
        if (calc.totalCents <= 0) { skipped++; continue; }
        const due = `${cycle}-${String(contract.billingDay).padStart(2, '0')}`;
        const r = await tx.query(
          `INSERT INTO app.platform_invoices (tenant_id, kind, cycle, contract_version, due_date, lines, total_cents, external_reference, created_by)
           VALUES ($1,'monthly',$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
          [tenantId, cycle, contract.version, due, JSON.stringify(calc.lines), calc.totalCents, `plat:${tenantId}:${cycle}:monthly`, a.userId],
        );
        if (!r.rowCount) { skipped++; continue; }
        created.push(r.rows[0].id);
        await this.log(tx, a, tenantId, 'platform.billing.invoice.create', 'platform_invoice', r.rows[0].id, { after: { cycle, totalCents: calc.totalCents, unitsAlert: calc.unitsAlert } });
      }
    });
    let issued = 0, failed = 0;
    for (const id of created) {
      try { await this.issue(a, id); issued++; } catch { failed++; }
    }
    return { created: created.length, skipped, issued, failed };
  }

  /** Emite a fatura no Asaas da SECURITY3C. A fatura emitida não muda; falha deixa em rascunho com o motivo. */
  async issue(a: Actor, invoiceId: string): Promise<void> {
    const inv = await this.plat(async (tx) => {
      const r = (await tx.query(`SELECT i.id, i.tenant_id, i.status, i.due_date::text, i.total_cents::text, i.cycle, i.kind, i.external_reference, t.legal_name, t.cnpj FROM app.platform_invoices i JOIN app.tenants t ON t.id=i.tenant_id WHERE i.id=$1`, [invoiceId])).rows[0];
      if (!r) throw notFound('Fatura não encontrada');
      if (r.status !== 'draft') throw conflict('Só fatura em rascunho pode ser emitida');
      return { ...r, api: await this.platformApi(tx) };
    });
    try {
      const today = todayBR();
      const due = inv.due_date < today ? addDays(today, 3) : inv.due_date;
      const cus = await inv.api.ensureCustomer({ name: inv.legal_name, cpfCnpj: inv.cnpj, externalReference: inv.tenant_id });
      const p = await inv.api.createPayment({ customerId: cus.id, valueCents: Number(inv.total_cents), dueDate: due, description: `Plataforma SECURITY3C ${inv.cycle}`, externalReference: inv.external_reference, fineBp: 200, interestBp: 100, discountBp: 0, discountDays: 0 });
      await this.plat(async (tx) => {
        await tx.query(`UPDATE app.platform_invoices SET status='issued', due_date=$2, asaas_payment_id=$3, invoice_url=$4, bank_slip_url=$5, barcode_line=$6, pix_payload=$7, issue_error=NULL, updated_at=now() WHERE id=$1 AND status='draft'`, [invoiceId, due, p.id, p.invoiceUrl, p.boletoUrl, p.barcodeLine, p.pixPayload]);
        await this.log(tx, a, inv.tenant_id, 'platform.billing.invoice.issue', 'platform_invoice', invoiceId, { after: { cycle: inv.cycle, dueDate: due } });
      });
      await this.nfse.emitSilently(a, invoiceId); // só emite se a configuração pedir a nota na emissão
    } catch (e) {
      const msg = e instanceof AsaasError ? e.message : 'Falha ao emitir a fatura';
      await this.plat((tx) => tx.query(`UPDATE app.platform_invoices SET issue_error=$2, updated_at=now() WHERE id=$1 AND status='draft'`, [invoiceId, msg.slice(0, 300)]));
      throw invalid(msg);
    }
  }

  async cancelInvoice(a: Actor, invoiceId: string, reason: string) {
    const inv = await this.plat(async (tx) => {
      const r = (await tx.query(`SELECT tenant_id, status, asaas_payment_id FROM app.platform_invoices WHERE id=$1`, [invoiceId])).rows[0];
      if (!r) throw notFound('Fatura não encontrada');
      if (r.status === 'cancelled' || r.status === 'credited') throw conflict('A fatura já foi encerrada');
      return { ...r, api: r.asaas_payment_id && r.status !== 'paid' && r.status !== 'paid_late' ? await this.platformApi(tx) : null };
    });
    const paid = inv.status === 'paid' || inv.status === 'paid_late';
    if (inv.api && inv.asaas_payment_id) {
      try { await inv.api.cancelPayment(inv.asaas_payment_id); } catch (e) { throw invalid(e instanceof AsaasError ? e.message : 'Não foi possível cancelar no Asaas'); }
    }
    await this.plat(async (tx) => {
      await tx.query(`UPDATE app.platform_invoices SET status=$2, cancel_reason=$3, updated_at=now() WHERE id=$1`, [invoiceId, paid ? 'credited' : 'cancelled', reason]);
      await this.log(tx, a, inv.tenant_id, paid ? 'platform.billing.invoice.credit' : 'platform.billing.invoice.cancel', 'platform_invoice', invoiceId, { before: { status: inv.status }, after: { reason } });
      await this.commissions.reverse(tx, a, invoiceId, reason);
      await this.evaluate(tx, inv.tenant_id, a);
    });
    await this.nfse.cancelFor(a, invoiceId, reason);
  }

  async invoices(filter: { tenantId?: string; status?: string }): Promise<InvoiceView[]> {
    return this.plat(async (tx) => {
      const p: unknown[] = [];
      const w: string[] = [];
      if (filter.tenantId) { p.push(filter.tenantId); w.push(`i.tenant_id=$${p.length}`); }
      if (filter.status === 'open') w.push(`i.status IN ('issued','overdue')`);
      else if (filter.status) { p.push(filter.status); w.push(`i.status=$${p.length}`); }
      const { rows } = await tx.query<InvRow>(`${INV_SELECT} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY i.cycle DESC, i.created_at DESC LIMIT 300`, p);
      return rows.map((r) => toInvoice(r, todayBR(), true));
    });
  }

  /** Reavalia todos os condomínios (chamado pelo superadmin e por rotina diária). */
  async evaluateAll(a: Actor): Promise<{ changed: number }> {
    return this.plat(async (tx) => {
      const { rows } = await tx.query<{ tenant_id: string; status: string }>(`SELECT tenant_id, status FROM app.subscriptions`);
      let changed = 0;
      for (const r of rows) if ((await this.evaluate(tx, r.tenant_id, a)) !== r.status) changed++;
      return { changed };
    });
  }

  async overview() {
    const today = todayBR();
    return this.plat(async (tx) => {
      const subs = (await tx.query(`SELECT s.tenant_id, s.status, t.legal_name, s.grace_until::text FROM app.subscriptions s JOIN app.tenants t ON t.id=s.tenant_id ORDER BY t.legal_name`)).rows;
      let mrr = 0;
      const byStatus: Record<string, number> = {};
      const rows = [];
      for (const s of subs) {
        byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
        const c = await this.currentContract(tx, s.tenant_id);
        let m = 0;
        try { m = c ? this.monthly(c) : 0; } catch { m = 0; } // contrato malformado não derruba o painel
        if (c && ['active', 'past_due', 'restricted', 'suspended'].includes(s.status)) mrr += m;
        const active = await this.activeUnits(tx, s.tenant_id);
        const tol = c ? Math.floor((c.unitsContracted * UNITS_TOLERANCE_BP) / 10000) : 0;
        rows.push({ tenantId: s.tenant_id, name: s.legal_name, status: s.status, monthlyCents: m, unitsContracted: c?.unitsContracted ?? 0, activeUnits: active, unitsAlert: !!c && active > c.unitsContracted + tol, accepted: !!c?.acceptedAt, graceUntil: s.grace_until });
      }
      const open = (await tx.query(`SELECT coalesce(sum(total_cents) FILTER (WHERE due_date < $1::date),0)::text AS overdue, coalesce(sum(total_cents),0)::text AS open FROM app.platform_invoices WHERE status IN ('issued','overdue')`, [today])).rows[0];
      return { mrrCents: mrr, byStatus, openCents: Number(open.open), overdueCents: Number(open.overdue), tenants: rows };
    });
  }

  // ---------- Consumo medido ----------

  async recordUsage(tenantId: string, e: { eventId: string; meter: Meter; quantity: number }) {
    const cycle = cycleOf(todayBR());
    await this.plat(async (tx) => {
      await tx.query(
        `INSERT INTO app.usage_counters (tenant_id, meter, cycle, quantity, last_event_id) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, meter, cycle) DO UPDATE SET quantity = app.usage_counters.quantity + EXCLUDED.quantity, last_event_id = EXCLUDED.last_event_id
         WHERE app.usage_counters.last_event_id IS DISTINCT FROM EXCLUDED.last_event_id`,
        [tenantId, e.meter, cycle, e.quantity, e.eventId],
      );
    });
  }

  // ---------- Webhook (conta SECURITY3C) ----------

  async webhook(token: string | undefined, body: unknown): Promise<{ ok: true }> {
    const parsed = eventSchema.safeParse(body);
    const sys: Actor = { userId: null, ip: '', userAgent: 'asaas-webhook-plataforma', sessionId: null };
    const paidNow: string[] = [];
    const closedNow: string[] = [];
    await this.plat(async (tx) => {
      const conf = (await tx.query<{ webhook_token_hash: string }>(`SELECT webhook_token_hash FROM app.platform_asaas_config`)).rows[0];
      const a = Buffer.from(sha(token ?? ''), 'hex');
      const b = Buffer.from(conf?.webhook_token_hash ?? '0'.repeat(64), 'hex');
      if (!token || !conf || a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Não autorizado' });
      if (!parsed.success) throw invalid('Evento inválido');
      const e = parsed.data;
      const ins = await tx.query(`INSERT INTO app.platform_asaas_events (event_id, type, payment_id, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (event_id) DO NOTHING`, [e.id, e.event, e.payment?.id ?? null, JSON.stringify({ event: e.event, payment: e.payment })]);
      if (!ins.rowCount) return;
      let outcome = 'ignored';
      const inv = e.payment ? (await tx.query<{ id: string; tenant_id: string; status: InvoiceView['status']; due_date: string }>(`SELECT id, tenant_id, status, due_date::text FROM app.platform_invoices WHERE asaas_payment_id=$1 FOR UPDATE`, [e.payment.id])).rows[0] : undefined;
      if (!inv) outcome = 'unknown_payment';
      else {
        const paidOn = (e.payment?.paymentDate ?? todayBR()).slice(0, 10);
        let next: InvoiceView['status'] | null = null;
        const closed = inv.status === 'cancelled' || inv.status === 'credited';
        const paid = inv.status === 'paid' || inv.status === 'paid_late';
        if (!closed) {
          if (e.event === 'PAYMENT_CONFIRMED' || e.event === 'PAYMENT_RECEIVED') next = paid ? null : paidOn > inv.due_date ? 'paid_late' : 'paid';
          else if (e.event === 'PAYMENT_OVERDUE') next = inv.status === 'issued' ? 'overdue' : null;
          else if (e.event === 'PAYMENT_REFUNDED' && paid) next = 'credited';
          else if (e.event === 'PAYMENT_DELETED' && !paid) next = 'cancelled';
        }
        if (next) {
          const isPaid = next === 'paid' || next === 'paid_late';
          const value = e.payment?.value !== undefined ? Math.round(e.payment.value * 100) : null;
          await tx.query(
            `UPDATE app.platform_invoices SET status=$2, updated_at=now(), paid_at = CASE WHEN $3 THEN $4::date::timestamptz ELSE paid_at END, paid_cents = CASE WHEN $3 THEN coalesce($5, total_cents) ELSE paid_cents END,
                    cancel_reason = CASE WHEN $2 IN ('cancelled','credited') THEN coalesce(cancel_reason, 'Alterado no Asaas') ELSE cancel_reason END WHERE id=$1`,
            [inv.id, next, isPaid, paidOn, value && value > 0 ? value : null],
          );
          outcome = `${inv.status}->${next}`;
          await this.log(tx, sys, inv.tenant_id, 'platform.billing.invoice.webhook', 'platform_invoice', inv.id, { before: { status: inv.status }, after: { status: next, event: e.event } });
          if (isPaid) {
            await this.commissions.accrue(tx, inv.id);
            paidNow.push(inv.id);
          } else if (next === 'credited' || next === 'cancelled') {
            await this.commissions.reverse(tx, sys, inv.id, 'Alterado no Asaas');
            closedNow.push(inv.id);
          }
          await this.evaluate(tx, inv.tenant_id, sys);
        } else outcome = 'no_change';
      }
      await tx.query(`UPDATE app.platform_asaas_events SET processed_at=now(), outcome=$2 WHERE event_id=$1`, [e.id, outcome]);
    });
    for (const id of paidNow) await this.nfse.emitSilently(sys, id);
    for (const id of closedNow) await this.nfse.cancelFor(sys, id, 'Fatura alterada no Asaas');
    return { ok: true };
  }
}
