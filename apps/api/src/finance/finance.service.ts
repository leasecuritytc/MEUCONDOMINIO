import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import {
  billingAllows,
  type SubscriptionStatus,
  AGING_BUCKETS,
  DEFAULT_FINANCE_SETTINGS,
  PAID_STATUSES,
  agingBucket,
  cents,
  daysBetween,
  effectiveChargeStatus,
  nextChargeStatus,
  splitPeriod,
  webhookPayloadSchema,
  type AsaasMode,
  type ChargeKind,
  type ChargeStatus,
  type ChargeView,
  type ConnectionView,
  type DelinquencyReport,
  type FinanceOverview,
  type FinanceSettings,
  type MyChargeView,
  type PendingFine,
  type PeriodInput,
  type PeriodPreview,
  type PeriodView,
  type SplitMethod,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { decryptPII, encryptPII } from '../common/pii';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';
import { HttpAsaas } from './asaas.http';
import { MockAsaas } from './asaas.mock';
import { AsaasError, type AsaasPort } from './asaas.port';

const NIL = '00000000-0000-0000-0000-000000000000';
const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const UNIT_LABEL = (a: string) => `concat_ws(' › ', nullif(app.structure_path(${a}.structure_id), ''), ${a}.code)`;
/** Quem recebe a cobrança: responsável financeiro ativo; senão, o proprietário ativo mais antigo. */
const PAYER_SQL = `
  SELECT DISTINCT ON (o.unit_id) o.unit_id, o.person_id, p.full_name, (p.cpf_enc IS NOT NULL) AS has_cpf
    FROM app.occupancies o JOIN app.people p ON p.id = o.person_id AND p.ended_at IS NULL
   WHERE o.ends_on IS NULL AND (o.is_financial_responsible OR o.relation = 'owner')
   ORDER BY o.unit_id, o.is_financial_responsible DESC, o.starts_on`;

interface ConnRow {
  mode: AsaasMode;
  status: string;
  api_key_enc: string | null;
  api_key_last4: string | null;
  webhook_token_hash: string | null;
  account_cnpj: string | null;
  connected_at: Date | null;
  disconnect_reason: string | null;
}
interface PeriodRow {
  id: string;
  competence: string;
  description: string;
  kind: ChargeKind;
  method: SplitMethod;
  total_cents: string;
  due_date: string;
  status: PeriodView['status'];
}
interface ChargeRow {
  id: string;
  unit_id: string;
  unit_label: string;
  payer_name: string;
  kind: ChargeKind;
  description: string;
  amount_cents: string;
  due_date: string;
  status: ChargeStatus;
  issue_status: 'queued' | 'issued' | 'failed';
  issue_error: string | null;
  paid_at: Date | null;
  paid_via: 'asaas' | 'manual' | null;
  competence: string | null;
  invoice_url: string | null;
  boleto_url: string | null;
  barcode_line: string | null;
  pix_payload: string | null;
}

const CHARGE_SELECT = `
  SELECT c.id, c.unit_id, ${UNIT_LABEL('u')} AS unit_label, p.full_name AS payer_name, c.kind, c.description,
         c.amount_cents::text, c.due_date::text, c.status, c.issue_status, c.issue_error, c.paid_at, c.paid_via,
         fp.competence, c.invoice_url, c.boleto_url, c.barcode_line, c.pix_payload
    FROM app.charges c JOIN app.units u ON u.id = c.unit_id JOIN app.people p ON p.id = c.payer_person_id
    LEFT JOIN app.fee_periods fp ON fp.id = c.period_id`;

@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private async tx<T>(ctx: Pick<RequestContext, 'tenantId' | 'userId'>, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withTenant(ctx, fn);
    } catch (err) {
      mapPgError(err);
    }
  }
  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, type: string, id: string | null, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, ctx, { action, resource: { type, id }, outcome: 'success', diff });
  }

  // ---------- Conexão com o Asaas ----------

  private adapter(mode: AsaasMode, apiKey: string): AsaasPort {
    if (mode === 'mock') {
      if (process.env.NODE_ENV === 'production') throw invalid('O modo de teste não existe em produção');
      return new MockAsaas(apiKey);
    }
    return new HttpAsaas(mode, apiKey);
  }

  private toConnection(r: ConnRow | undefined): ConnectionView {
    if (!r) return { status: 'not_connected', mode: null, keyLast4: null, accountCnpj: null, connectedAt: null, disconnectReason: null };
    return { status: r.status as ConnectionView['status'], mode: r.mode, keyLast4: r.api_key_last4, accountCnpj: r.account_cnpj, connectedAt: r.connected_at?.toISOString() ?? null, disconnectReason: r.disconnect_reason };
  }

  async connection(ctx: RequestContext): Promise<ConnectionView> {
    return this.tx(ctx, async (tx) => this.toConnection((await tx.query<ConnRow>(`SELECT * FROM app.asaas_connections`)).rows[0]));
  }

  /** Valida a chave, confere que a conta é do CNPJ do condomínio e grava cifrada. A chave nunca volta. */
  async connect(ctx: RequestContext, input: { mode: AsaasMode; apiKey: string }): Promise<{ connection: ConnectionView; webhookToken?: string; webhookUrl: string | null }> {
    const api = this.adapter(input.mode, input.apiKey);
    const tenant = await this.tx(ctx, async (tx) => (await tx.query<{ cnpj: string }>(`SELECT cnpj FROM app.tenants WHERE id = $1`, [ctx.tenantId])).rows[0]);
    let cnpj: string;
    try {
      cnpj = (await api.validate()).cnpj;
    } catch (e) {
      throw invalid(e instanceof AsaasError ? e.message : 'Não foi possível validar a chave');
    }
    if (cnpj !== tenant?.cnpj) throw invalid('A conta do Asaas não pertence ao CNPJ deste condomínio');
    const token = randomBytes(24).toString('hex');
    const base = process.env.API_PUBLIC_URL?.replace(/\/$/, '');
    const webhookUrl = base ? `${base}/webhooks/asaas/${ctx.tenantId}` : null;
    if (webhookUrl && input.mode !== 'mock') {
      try {
        await api.registerWebhook(webhookUrl, token);
      } catch (e) {
        throw invalid(e instanceof AsaasError ? `Webhook: ${e.message}` : 'Não foi possível registrar o webhook no Asaas');
      }
    }
    await this.tx(ctx, async (tx) => {
      await tx.query(
        `INSERT INTO app.asaas_connections (tenant_id, mode, status, api_key_enc, api_key_last4, webhook_token_hash, account_cnpj, connected_at, disconnected_at, disconnect_reason, updated_by, updated_at)
         VALUES ($1,$2,'connected',$3,$4,$5,$6,now(),NULL,NULL,$7,now())
         ON CONFLICT (tenant_id) DO UPDATE SET mode=$2, status='connected', api_key_enc=$3, api_key_last4=$4, webhook_token_hash=$5, account_cnpj=$6, connected_at=now(), disconnected_at=NULL, disconnect_reason=NULL, updated_by=$7, updated_at=now()`,
        [ctx.tenantId, input.mode, encryptPII(input.apiKey), input.apiKey.slice(-4), sha(token), cnpj, ctx.userId],
      );
      // Nunca registra a chave: só o modo e os 4 últimos caracteres.
      await this.log(tx, ctx, 'finance.asaas.connect', 'asaas_connection', ctx.tenantId, { after: { mode: input.mode, keyLast4: input.apiKey.slice(-4), cnpj } });
    });
    return { connection: await this.connection(ctx), webhookToken: input.mode === 'mock' ? token : undefined, webhookUrl };
  }

  async disconnect(ctx: RequestContext, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.asaas_connections SET status='disconnected', api_key_enc=NULL, webhook_token_hash=NULL, disconnected_at=now(), disconnect_reason=$1, updated_by=$2, updated_at=now() WHERE status='connected'`, [reason, ctx.userId]);
      if (!r.rowCount) throw conflict('O condomínio não está conectado ao Asaas');
      await this.log(tx, ctx, 'finance.asaas.disconnect', 'asaas_connection', ctx.tenantId, { after: { reason } });
    });
  }

  private async activeAdapter(tx: pg.PoolClient): Promise<AsaasPort> {
    const c = (await tx.query<ConnRow>(`SELECT * FROM app.asaas_connections WHERE status='connected'`)).rows[0];
    if (!c?.api_key_enc) throw conflict('Conecte a conta do Asaas antes de emitir cobranças');
    return this.adapter(c.mode, decryptPII(c.api_key_enc));
  }

  // ---------- Configuração ----------

  async settings(ctx: RequestContext): Promise<FinanceSettings> {
    return this.tx(ctx, (tx) => this.loadSettings(tx));
  }
  private async loadSettings(tx: pg.PoolClient): Promise<FinanceSettings> {
    const r = (await tx.query<{ due_day: number; fine_bp: number; interest_bp: number; discount_bp: number; discount_days: number }>(`SELECT * FROM app.finance_settings`)).rows[0];
    return r ? { dueDay: r.due_day, fineBp: r.fine_bp, interestBp: r.interest_bp, discountBp: r.discount_bp, discountDays: r.discount_days } : DEFAULT_FINANCE_SETTINGS;
  }
  async saveSettings(ctx: RequestContext, s: FinanceSettings): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await this.loadSettings(tx);
      await tx.query(
        `INSERT INTO app.finance_settings (tenant_id, due_day, fine_bp, interest_bp, discount_bp, discount_days, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id) DO UPDATE SET due_day=$2, fine_bp=$3, interest_bp=$4, discount_bp=$5, discount_days=$6, updated_by=$7, updated_at=now()`,
        [ctx.tenantId, s.dueDay, s.fineBp, s.interestBp, s.discountBp, s.discountDays, ctx.userId],
      );
      await this.log(tx, ctx, 'finance.settings.update', 'finance_settings', ctx.tenantId, { before, after: s });
    });
  }

  // ---------- Competências ----------

  private periodView(r: PeriodRow, c: { total: number; issued: number; failed: number; paid: number; open: number }): PeriodView {
    return { id: r.id, competence: r.competence, description: r.description, kind: r.kind, method: r.method, totalCents: Number(r.total_cents), dueDate: r.due_date, status: r.status, charges: c };
  }
  private readonly PERIOD_SQL = `
    SELECT fp.id, fp.competence, fp.description, fp.kind, fp.method, fp.total_cents::text, fp.due_date::text, fp.status,
           count(c.id)::int AS total, count(c.id) FILTER (WHERE c.issue_status='issued')::int AS issued,
           count(c.id) FILTER (WHERE c.issue_status='failed')::int AS failed,
           count(c.id) FILTER (WHERE c.status IN ('received','received_late','confirmed'))::int AS paid,
           count(c.id) FILTER (WHERE c.status IN ('pending','overdue'))::int AS open
      FROM app.fee_periods fp LEFT JOIN app.charges c ON c.period_id = fp.id AND c.status NOT IN ('cancelled','refunded')`;

  async periods(ctx: RequestContext): Promise<PeriodView[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<PeriodRow & { total: number; issued: number; failed: number; paid: number; open: number }>(`${this.PERIOD_SQL} GROUP BY fp.id ORDER BY fp.competence DESC, fp.created_at DESC LIMIT 60`);
      return rows.map((r) => this.periodView(r, { total: r.total, issued: r.issued, failed: r.failed, paid: r.paid, open: r.open }));
    });
  }

  private async loadPeriod(tx: pg.PoolClient, id: string, lock = false): Promise<PeriodView> {
    if (lock) await tx.query(`SELECT 1 FROM app.fee_periods WHERE id=$1 FOR UPDATE`, [id]);
    const r = (await tx.query<PeriodRow & { total: number; issued: number; failed: number; paid: number; open: number }>(`${this.PERIOD_SQL} WHERE fp.id=$1 GROUP BY fp.id`, [id])).rows[0];
    if (!r) throw notFound('Competência');
    return this.periodView(r, { total: r.total, issued: r.issued, failed: r.failed, paid: r.paid, open: r.open });
  }

  async createPeriod(ctx: RequestContext, input: PeriodInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      // M13: assinatura restrita ou suspensa não abre novas competências (leitura, regularização e acesso físico seguem livres).
      const sub = (await tx.query<{ status: SubscriptionStatus }>(`SELECT status FROM app.subscriptions WHERE tenant_id = $1`, [ctx.tenantId])).rows[0];
      if (sub && !billingAllows(sub.status, 'new_period')) throw conflict('A assinatura da plataforma está pendente: regularize a fatura para abrir novas competências');
      const dup = await tx.query(`SELECT 1 FROM app.fee_periods WHERE competence=$1 AND kind=$2 AND description=$3 AND status <> 'closed'`, [input.competence, input.kind, input.description]);
      if (dup.rowCount) throw conflict('Já existe uma competência igual em andamento');
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.fee_periods (tenant_id, competence, description, kind, method, total_cents, due_date, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [ctx.tenantId, input.competence, input.description, input.kind, input.method, input.totalCents, input.dueDate, ctx.userId],
      );
      await this.log(tx, ctx, 'finance.period.create', 'fee_period', rows[0]!.id, { after: { competence: input.competence, kind: input.kind, method: input.method, totalCents: input.totalCents } });
      return rows[0]!;
    });
  }

  /** Rateio + pagador de cada unidade. Não grava nada. */
  private async buildPreview(tx: pg.PoolClient, period: PeriodView): Promise<PeriodPreview & { payers: Map<string, string> }> {
    const units = (
      await tx.query<{ id: string; label: string; ideal_fraction: string | null; area_m2: string | null; payer_id: string | null; payer_name: string | null; has_cpf: boolean | null }>(
        `SELECT u.id, ${UNIT_LABEL('u')} AS label, u.ideal_fraction::text, u.area_m2::text, pay.person_id AS payer_id, pay.full_name AS payer_name, pay.has_cpf
           FROM app.units u LEFT JOIN (${PAYER_SQL}) pay ON pay.unit_id = u.id WHERE u.ended_at IS NULL ORDER BY label`,
      )
    ).rows;
    const split = splitPeriod(period.method, cents(period.totalCents), units.map((u) => ({ unitId: u.id, label: u.label, idealFraction: u.ideal_fraction, areaM2: u.area_m2 })));
    const byId = new Map(units.map((u) => [u.id, u]));
    const lines = split.lines.map((l) => {
      const u = byId.get(l.unitId)!;
      return { unitId: l.unitId, label: l.label, amountCents: l.amountCents as number, payerName: u.payer_name, payerHasCpf: !!u.has_cpf };
    });
    const problems = [...split.problems];
    const noPayer = lines.filter((l) => !l.payerName).length;
    const noCpf = lines.filter((l) => l.payerName && !l.payerHasCpf).length;
    if (noPayer) problems.push(`${noPayer} unidade(s) sem responsável financeiro`);
    if (noCpf) problems.push(`${noCpf} responsável(is) financeiro(s) sem CPF (o boleto exige)`);
    const sumCents = lines.reduce((a, l) => a + l.amountCents, 0);
    if (!split.problems.length && sumCents !== period.totalCents) problems.push('A soma das parcelas não fecha o total (erro interno de rateio)');
    return {
      period,
      lines,
      problems,
      sumCents,
      canApprove: period.status === 'draft' && problems.length === 0 && lines.length > 0,
      payers: new Map(units.filter((u) => u.payer_id).map((u) => [u.id, u.payer_id!])),
    };
  }

  async preview(ctx: RequestContext, id: string): Promise<PeriodPreview> {
    return this.tx(ctx, async (tx) => {
      const { payers: _p, ...p } = await this.buildPreview(tx, await this.loadPeriod(tx, id));
      return p;
    });
  }

  /** Aprova: cria as cobranças (na fila) numa transação só; depois `issue` as envia ao Asaas. */
  async approve(ctx: RequestContext, id: string): Promise<PeriodView> {
    return this.tx(ctx, async (tx) => {
      const period = await this.loadPeriod(tx, id, true);
      if (period.status !== 'draft') throw conflict('Só é possível aprovar uma competência em rascunho');
      const pv = await this.buildPreview(tx, period);
      if (!pv.canApprove) throw invalid(pv.problems[0] ?? 'Não há o que cobrar');
      const s = await this.loadSettings(tx);
      for (const l of pv.lines) {
        await tx.query(
          `INSERT INTO app.charges (tenant_id, period_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, external_reference, fine_bp, interest_bp, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [ctx.tenantId, id, l.unitId, pv.payers.get(l.unitId), period.kind, period.description, l.amountCents, period.dueDate, `s3c:${id}:${l.unitId}`, s.fineBp, s.interestBp, ctx.userId],
        );
      }
      await tx.query(`UPDATE app.fee_periods SET status='approved', approved_by=$2, approved_at=now() WHERE id=$1`, [id, ctx.userId]);
      await this.log(tx, ctx, 'finance.period.approve', 'fee_period', id, { after: { charges: pv.lines.length, sumCents: pv.sumCents } });
      return this.loadPeriod(tx, id);
    });
  }

  /** Emite um lote (até `limit`) de cobranças na fila ou com falha. Repetir até `remaining` chegar a 0. */
  async issue(ctx: RequestContext, periodId: string, limit = 100): Promise<{ issued: number; failed: number; remaining: number }> {
    const { api, batch, settings } = await this.tx(ctx, async (tx) => {
      const p = await this.loadPeriod(tx, periodId);
      if (p.status === 'draft') throw conflict('Aprove a competência antes de emitir');
      if (p.status === 'closed') throw conflict('Competência fechada');
      const api = await this.activeAdapter(tx);
      await tx.query(`UPDATE app.fee_periods SET status='issuing' WHERE id=$1 AND status='approved'`, [periodId]);
      const batch = (
        await tx.query<{ id: string; amount_cents: string; due_date: string; description: string; external_reference: string; fine_bp: number; interest_bp: number; payer_person_id: string; name: string; cpf_enc: string | null; email: string | null }>(
          `SELECT c.id, c.amount_cents::text, c.due_date::text, c.description, c.external_reference, c.fine_bp, c.interest_bp, c.payer_person_id, p.full_name AS name, p.cpf_enc, p.email
             FROM app.charges c JOIN app.people p ON p.id = c.payer_person_id
            WHERE c.period_id=$1 AND c.issue_status IN ('queued','failed') AND c.status='pending' ORDER BY c.created_at LIMIT $2`,
          [periodId, limit],
        )
      ).rows;
      return { api, batch, settings: await this.loadSettings(tx) };
    });
    let issued = 0;
    let failed = 0;
    for (const c of batch) {
      try {
        if (!c.cpf_enc) throw new AsaasError('Responsável financeiro sem CPF');
        const cus = await api.ensureCustomer({ name: c.name, cpfCnpj: decryptPII(c.cpf_enc).replace(/\D/g, ''), email: c.email, externalReference: `s3c:person:${c.payer_person_id}` });
        const pay = await api.createPayment({ customerId: cus.id, valueCents: Number(c.amount_cents), dueDate: c.due_date, description: c.description, externalReference: c.external_reference, fineBp: c.fine_bp, interestBp: c.interest_bp, discountBp: settings.discountBp, discountDays: settings.discountDays });
        await this.tx(ctx, (tx) =>
          tx.query(
            `UPDATE app.charges SET issue_status='issued', issue_error=NULL, asaas_customer_id=$2, asaas_payment_id=$3, invoice_url=$4, boleto_url=$5, barcode_line=$6, pix_payload=$7, updated_at=now() WHERE id=$1`,
            [c.id, cus.id, pay.id, pay.invoiceUrl, pay.boletoUrl, pay.barcodeLine, pay.pixPayload],
          ),
        );
        issued++;
      } catch (e) {
        failed++;
        const msg = (e instanceof AsaasError ? e.message : 'Falha ao emitir').slice(0, 300);
        await this.tx(ctx, (tx) => tx.query(`UPDATE app.charges SET issue_status='failed', issue_error=$2, updated_at=now() WHERE id=$1`, [c.id, msg]));
      }
    }
    return this.tx(ctx, async (tx) => {
      const left = (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.charges WHERE period_id=$1 AND status='pending' AND issue_status IN ('queued','failed')`, [periodId])).rows[0]!.n;
      if (left === 0) await tx.query(`UPDATE app.fee_periods SET status='issued', issued_at=now() WHERE id=$1 AND status IN ('approved','issuing')`, [periodId]);
      await this.log(tx, ctx, 'finance.period.issue', 'fee_period', periodId, { after: { issued, failed, remaining: left } });
      return { issued, failed, remaining: left };
    });
  }

  async closePeriod(ctx: RequestContext, id: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const p = await this.loadPeriod(tx, id, true);
      if (p.status !== 'issued') throw conflict('Só uma competência emitida pode ser fechada');
      if (p.charges.open > 0) throw conflict(`Ainda há ${p.charges.open} cobrança(s) em aberto`);
      await tx.query(`UPDATE app.fee_periods SET status='closed', closed_at=now() WHERE id=$1`, [id]);
      await this.log(tx, ctx, 'finance.period.close', 'fee_period', id);
    });
  }

  // ---------- Cobranças ----------

  private toCharge(r: ChargeRow, today = todayBR()): ChargeView {
    return {
      id: r.id, unitId: r.unit_id, unitLabel: r.unit_label, payerName: r.payer_name, kind: r.kind, description: r.description, amountCents: Number(r.amount_cents), dueDate: r.due_date,
      status: effectiveChargeStatus(r.status, r.due_date, today), issueStatus: r.issue_status, issueError: r.issue_error, paidAt: r.paid_at?.toISOString() ?? null, paidVia: r.paid_via, competence: r.competence,
    };
  }

  async charges(ctx: RequestContext, f: { periodId?: string; status?: string; unitId?: string }): Promise<ChargeView[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<ChargeRow>(
        `${CHARGE_SELECT} WHERE ($1::uuid IS NULL OR c.period_id=$1) AND ($2::uuid IS NULL OR c.unit_id=$2)
            AND ($3::text IS NULL OR c.status=$3 OR ($3='overdue' AND c.status='pending' AND c.due_date < current_date))
          ORDER BY c.due_date DESC, u.code LIMIT 500`,
        [f.periodId ?? null, f.unitId ?? null, f.status ?? null],
      );
      return rows.map((r) => this.toCharge(r));
    });
  }

  async createStandalone(ctx: RequestContext, i: { unitId: string; kind: 'extra' | 'other'; description: string; amountCents: number; dueDate: string }): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const payer = (await tx.query<{ person_id: string; has_cpf: boolean }>(`SELECT person_id, has_cpf FROM (${PAYER_SQL}) q WHERE unit_id=$1`, [i.unitId])).rows[0];
      if (!payer) throw invalid('A unidade não tem responsável financeiro');
      if (!payer.has_cpf) throw invalid('O responsável financeiro não tem CPF');
      const s = await this.loadSettings(tx);
      const ref = `s3c:avulsa:${randomBytes(8).toString('hex')}`;
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.charges (tenant_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, external_reference, fine_bp, interest_bp, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [ctx.tenantId, i.unitId, payer.person_id, i.kind, i.description, i.amountCents, i.dueDate, ref, s.fineBp, s.interestBp, ctx.userId],
      );
      await this.log(tx, ctx, 'finance.charge.create', 'charge', rows[0]!.id, { after: { unitId: i.unitId, kind: i.kind, amountCents: i.amountCents } });
      return rows[0]!;
    });
  }

  /** Emite avulsas/multas na fila (sem competência). */
  async issueStandalone(ctx: RequestContext, chargeId: string): Promise<void> {
    const { api, c, settings } = await this.tx(ctx, async (tx) => {
      const api = await this.activeAdapter(tx);
      const c = (
        await tx.query<{ id: string; amount_cents: string; due_date: string; description: string; external_reference: string; fine_bp: number; interest_bp: number; payer_person_id: string; name: string; cpf_enc: string | null; email: string | null }>(
          `SELECT c.id, c.amount_cents::text, c.due_date::text, c.description, c.external_reference, c.fine_bp, c.interest_bp, c.payer_person_id, p.full_name AS name, p.cpf_enc, p.email
             FROM app.charges c JOIN app.people p ON p.id=c.payer_person_id WHERE c.id=$1 AND c.issue_status IN ('queued','failed') AND c.status='pending'`,
          [chargeId],
        )
      ).rows[0];
      if (!c) throw conflict('Cobrança não está na fila de emissão');
      return { api, c, settings: await this.loadSettings(tx) };
    });
    try {
      if (!c.cpf_enc) throw new AsaasError('Responsável financeiro sem CPF');
      const cus = await api.ensureCustomer({ name: c.name, cpfCnpj: decryptPII(c.cpf_enc).replace(/\D/g, ''), email: c.email, externalReference: `s3c:person:${c.payer_person_id}` });
      const pay = await api.createPayment({ customerId: cus.id, valueCents: Number(c.amount_cents), dueDate: c.due_date, description: c.description, externalReference: c.external_reference, fineBp: c.fine_bp, interestBp: c.interest_bp, discountBp: settings.discountBp, discountDays: settings.discountDays });
      await this.tx(ctx, async (tx) => {
        await tx.query(`UPDATE app.charges SET issue_status='issued', issue_error=NULL, asaas_customer_id=$2, asaas_payment_id=$3, invoice_url=$4, boleto_url=$5, barcode_line=$6, pix_payload=$7, updated_at=now() WHERE id=$1`, [c.id, cus.id, pay.id, pay.invoiceUrl, pay.boletoUrl, pay.barcodeLine, pay.pixPayload]);
        await this.log(tx, ctx, 'finance.charge.issue', 'charge', c.id);
      });
    } catch (e) {
      const msg = (e instanceof AsaasError ? e.message : 'Falha ao emitir').slice(0, 300);
      await this.tx(ctx, (tx) => tx.query(`UPDATE app.charges SET issue_status='failed', issue_error=$2, updated_at=now() WHERE id=$1`, [c.id, msg]));
      throw invalid(msg);
    }
  }

  private async loadCharge(tx: pg.PoolClient, id: string) {
    const c = (await tx.query<{ id: string; status: ChargeStatus; issue_status: string; asaas_payment_id: string | null; amount_cents: string; sanction_id: string | null }>(`SELECT id, status, issue_status, asaas_payment_id, amount_cents::text, sanction_id FROM app.charges WHERE id=$1 FOR UPDATE`, [id])).rows[0];
    if (!c) throw notFound('Cobrança');
    return c;
  }

  /** Cobrança emitida é imutável: corrigir = cancelar (no Asaas também) e emitir outra. */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<void> {
    const c = await this.tx(ctx, (tx) => this.loadCharge(tx, id));
    if (PAID_STATUSES.includes(c.status)) throw conflict('Cobrança paga não pode ser cancelada; peça o estorno no Asaas');
    if (c.status === 'cancelled' || c.status === 'refunded') throw conflict('Cobrança já encerrada');
    if (c.asaas_payment_id) {
      const api = await this.tx(ctx, (tx) => this.activeAdapter(tx));
      try {
        await api.cancelPayment(c.asaas_payment_id);
      } catch (e) {
        throw invalid(e instanceof AsaasError ? e.message : 'Não foi possível cancelar no Asaas');
      }
    }
    await this.tx(ctx, async (tx) => {
      await this.loadCharge(tx, id);
      await tx.query(`UPDATE app.charges SET status='cancelled', manual_reason=NULL, updated_at=now() WHERE id=$1`, [id]);
      if (c.sanction_id) await tx.query(`UPDATE app.ticket_sanctions SET billing_status='pending_billing', charge_id=NULL WHERE id=$1`, [c.sanction_id]);
      await this.log(tx, ctx, 'finance.charge.cancel', 'charge', id, { before: { status: c.status }, after: { status: 'cancelled', reason } });
    });
  }

  /** Baixa manual: dinheiro recebido por fora. Exige motivo; avisa o Asaas para ele não cobrar de novo. */
  async markPaidManually(ctx: RequestContext, id: string, reason: string): Promise<void> {
    const c = await this.tx(ctx, (tx) => this.loadCharge(tx, id));
    if (!['pending', 'overdue'].includes(c.status)) throw conflict('Só cobrança em aberto pode receber baixa manual');
    const paidOn = todayBR();
    if (c.asaas_payment_id) {
      const api = await this.tx(ctx, (tx) => this.activeAdapter(tx));
      try {
        await api.receiveInCash(c.asaas_payment_id, paidOn, Number(c.amount_cents));
      } catch (e) {
        throw invalid(e instanceof AsaasError ? e.message : 'Não foi possível dar baixa no Asaas');
      }
    }
    await this.tx(ctx, async (tx) => {
      const cur = await this.loadCharge(tx, id);
      if (!['pending', 'overdue'].includes(cur.status)) throw conflict('A cobrança mudou de estado; atualize a tela');
      await tx.query(`UPDATE app.charges SET status=CASE WHEN due_date < current_date THEN 'received_late' ELSE 'received' END, paid_at=now(), paid_cents=amount_cents, paid_via='manual', manual_reason=$2, updated_at=now() WHERE id=$1`, [id, reason]);
      await this.log(tx, ctx, 'finance.charge.manual_payment', 'charge', id, { before: { status: cur.status }, after: { paidVia: 'manual', reason } });
    });
  }

  // ---------- Multas do M04 ----------

  async pendingFines(ctx: RequestContext): Promise<PendingFine[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ sanction_id: string; ticket_id: string; unit_label: string; amount: string; decided_at: Date; payer_name: string | null }>(
        `SELECT s.id AS sanction_id, s.ticket_id, ${UNIT_LABEL('u')} AS unit_label, s.fine_cents::text AS amount, s.decided_at, pay.full_name AS payer_name
           FROM app.ticket_sanctions s JOIN app.tickets t ON t.id = s.ticket_id JOIN app.units u ON u.id = t.respondent_unit_id
           LEFT JOIN (${PAYER_SQL}) pay ON pay.unit_id = u.id
          WHERE s.billing_status = 'pending_billing' ORDER BY s.decided_at`,
      );
      return rows.map((r) => ({ sanctionId: r.sanction_id, ticketId: r.ticket_id, unitLabel: r.unit_label, amountCents: Number(r.amount), decidedAt: r.decided_at.toISOString(), payerName: r.payer_name }));
    });
  }

  /** Transforma a multa mantida em cobrança. O autor da reclamação nunca aparece aqui. */
  async billFine(ctx: RequestContext, sanctionId: string, dueDate: string): Promise<{ id: string }> {
    const id = await this.tx(ctx, async (tx) => {
      const s = (await tx.query<{ id: string; fine_cents: string; respondent_unit_id: string; protocol: string }>(
        `SELECT s.id, s.fine_cents::text, t.respondent_unit_id, t.protocol::text FROM app.ticket_sanctions s JOIN app.tickets t ON t.id=s.ticket_id WHERE s.id=$1 AND s.billing_status='pending_billing' FOR UPDATE OF s`,
        [sanctionId],
      )).rows[0];
      if (!s) throw notFound('Multa pendente');
      const payer = (await tx.query<{ person_id: string; has_cpf: boolean }>(`SELECT person_id, has_cpf FROM (${PAYER_SQL}) q WHERE unit_id=$1`, [s.respondent_unit_id])).rows[0];
      if (!payer) throw invalid('A unidade não tem responsável financeiro');
      if (!payer.has_cpf) throw invalid('O responsável financeiro não tem CPF');
      const st = await this.loadSettings(tx);
      const ref = `s3c:multa:${s.id}`;
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.charges (tenant_id, sanction_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, external_reference, fine_bp, interest_bp, created_by)
         VALUES ($1,$2,$3,$4,'fine',$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [ctx.tenantId, s.id, s.respondent_unit_id, payer.person_id, `Multa condominial (chamado ${s.protocol})`, s.fine_cents, dueDate, ref, st.fineBp, st.interestBp, ctx.userId],
      );
      await tx.query(`UPDATE app.ticket_sanctions SET billing_status='billed', charge_id=$2 WHERE id=$1`, [s.id, rows[0]!.id]);
      await this.log(tx, ctx, 'finance.fine.bill', 'charge', rows[0]!.id, { after: { sanctionId: s.id, amountCents: Number(s.fine_cents) } });
      return rows[0]!.id;
    });
    await this.issueStandalone(ctx, id).catch(() => undefined); // se falhar fica "na fila" e pode ser reenviada
    return { id };
  }

  // ---------- Inadimplência e visão geral ----------

  async delinquency(ctx: RequestContext): Promise<DelinquencyReport> {
    const today = todayBR();
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ unit_id: string; unit_label: string; payer_name: string; n: number; total: string; oldest: string }>(
        `SELECT c.unit_id, ${UNIT_LABEL('u')} AS unit_label, (array_agg(p.full_name ORDER BY c.due_date))[1] AS payer_name, count(*)::int AS n, sum(c.amount_cents)::text AS total, min(c.due_date)::text AS oldest
           FROM app.charges c JOIN app.units u ON u.id=c.unit_id JOIN app.people p ON p.id=c.payer_person_id
          WHERE c.status IN ('pending','overdue') AND c.due_date < $1::date GROUP BY c.unit_id, u.id ORDER BY min(c.due_date)`,
        [today],
      );
      const list = rows.map((r) => {
        const days = daysBetween(r.oldest, today);
        return { unitId: r.unit_id, unitLabel: r.unit_label, payerName: r.payer_name, charges: r.n, totalCents: Number(r.total), oldestDueDate: r.oldest, daysOverdue: days, bucket: agingBucket(days) };
      });
      return {
        rows: list,
        totalCents: list.reduce((a, r) => a + r.totalCents, 0),
        byBucket: AGING_BUCKETS.map((b) => ({ bucket: b, units: list.filter((r) => r.bucket === b).length, totalCents: list.filter((r) => r.bucket === b).reduce((a, r) => a + r.totalCents, 0) })),
        note: 'Inadimplência nunca bloqueia acesso físico, portaria, abertura de portas nem avisos urgentes.',
      };
    });
  }

  async overview(ctx: RequestContext): Promise<FinanceOverview> {
    const today = todayBR();
    return this.tx(ctx, async (tx) => {
      const c = this.toConnection((await tx.query<ConnRow>(`SELECT * FROM app.asaas_connections`)).rows[0]);
      const t = (
        await tx.query<{ open: string; overdue: string; month: string; fines: number }>(
          `SELECT coalesce(sum(amount_cents) FILTER (WHERE status IN ('pending','overdue')),0)::text AS open,
                  coalesce(sum(amount_cents) FILTER (WHERE status IN ('pending','overdue') AND due_date < $1::date),0)::text AS overdue,
                  coalesce(sum(paid_cents) FILTER (WHERE paid_at >= date_trunc('month', now())),0)::text AS month,
                  (SELECT count(*)::int FROM app.ticket_sanctions WHERE billing_status='pending_billing') AS fines
             FROM app.charges`,
          [today],
        )
      ).rows[0]!;
      return { connection: c, settings: await this.loadSettings(tx), openCents: Number(t.open), overdueCents: Number(t.overdue), receivedMonthCents: Number(t.month), pendingFines: t.fines };
    });
  }

  /** Cobranças do próprio morador (ele é o pagador). 2ª via e Pix. */
  async myCharges(ctx: RequestContext): Promise<MyChargeView[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<ChargeRow>(
        `${CHARGE_SELECT} WHERE p.user_id = $1 AND c.status NOT IN ('cancelled') AND c.issue_status = 'issued' ORDER BY c.due_date DESC LIMIT 100`,
        [ctx.userId],
      );
      return rows.map((r) => ({ ...this.toCharge(r), invoiceUrl: r.invoice_url, boletoUrl: r.boleto_url, barcodeLine: r.barcode_line, pixPayload: r.pix_payload }));
    });
  }

  // ---------- Webhook ----------

  /** Público. Token conferido por hash; evento processado uma única vez; estado nunca regride. */
  async webhook(tenantId: string, token: string | undefined, body: unknown): Promise<{ ok: true }> {
    const sys = { tenantId, userId: NIL };
    const parsed = webhookPayloadSchema.safeParse(body);
    await this.tx(sys, async (tx) => {
      const conn = (await tx.query<{ webhook_token_hash: string | null }>(`SELECT webhook_token_hash FROM app.asaas_connections WHERE status='connected'`)).rows[0];
      const a = Buffer.from(sha(token ?? ''), 'hex');
      const b = Buffer.from(conn?.webhook_token_hash ?? '0'.repeat(64), 'hex');
      if (!token || !conn?.webhook_token_hash || a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Não autorizado' });
      if (!parsed.success) throw invalid('Evento inválido');
      const e = parsed.data;
      const ins = await tx.query(`INSERT INTO app.asaas_events (tenant_id, event_id, type, payment_id, payload) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, event_id) DO NOTHING`, [tenantId, e.id, e.event, e.payment?.id ?? null, JSON.stringify({ event: e.event, payment: e.payment })]);
      if (!ins.rowCount) return; // repetido: já foi tratado
      let outcome = 'ignored';
      const charge = e.payment ? (await tx.query<{ id: string; status: ChargeStatus; due_date: string }>(`SELECT id, status, due_date::text FROM app.charges WHERE asaas_payment_id=$1 FOR UPDATE`, [e.payment.id])).rows[0] : undefined;
      if (!charge) outcome = 'unknown_payment';
      else {
        const paidOn = (e.payment?.paymentDate ?? todayBR()).slice(0, 10);
        const next = nextChargeStatus(charge.status, e.event, { late: paidOn > charge.due_date });
        if (next) {
          const paid = PAID_STATUSES.includes(next);
          const value = e.payment?.value !== undefined ? Math.round(e.payment.value * 100) : null;
          await tx.query(
            `UPDATE app.charges SET status=$2, updated_at=now(),
                    paid_at = CASE WHEN $3 THEN $4::date::timestamptz ELSE paid_at END,
                    paid_cents = CASE WHEN $3 THEN coalesce($5, amount_cents) ELSE paid_cents END,
                    paid_via = CASE WHEN $3 THEN 'asaas' ELSE paid_via END
              WHERE id=$1`,
            [charge.id, next, paid, paidOn, value && value > 0 ? value : null],
          );
          outcome = `${charge.status}->${next}`;
          await this.audit.record(tx, { tenantId, userId: null, roles: [], ip: '', userAgent: 'asaas-webhook', sessionId: null }, { action: 'finance.charge.webhook', resource: { type: 'charge', id: charge.id }, outcome: 'success', diff: { before: { status: charge.status }, after: { status: next, event: e.event } } });
        } else outcome = 'no_change';
      }
      await tx.query(`UPDATE app.asaas_events SET processed_at=now(), outcome=$3 WHERE tenant_id=$1 AND event_id=$2`, [tenantId, e.id, outcome]);
    });
    return { ok: true };
  }
}

