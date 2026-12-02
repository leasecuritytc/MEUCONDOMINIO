import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ASSIGNEE_ACTIVE_STATUSES,
  formatDuration,
  idempotencyKeySchema,
  visitMoment,
  ASSIGNEE_ROLES,
  type Role,
  type AssignedWorkOrder,
  type AssigneeOption,
  DEFAULT_MAINTENANCE_SETTINGS,
  WO_STATUS_LABELS,
  approvalRequirement,
  addInterval,
  canApproveWorkOrder,
  canTransition,
  describeWorkOrderEvent,
  documentStatus,
  dueOccurrences,
  maskCPF,
  nextOccurrences,
  submitBlockers,
  warrantyUntil,
  type AssetInput,
  type AssetView,
  type DocumentInput,
  type DocumentStatus,
  type DocumentView,
  type MaintenanceKpis,
  type MaintenanceSettings,
  type PlanInput,
  type PlanView,
  type PublicMaintenance,
  type QuoteInput,
  type QuoteView,
  type SupplierInput,
  type SupplierView,
  type WorkOrderDetail,
  type WorkOrderInput,
  type WorkOrderListItem,
  type WorkOrderStatus,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { cpfHash } from '../common/crypto';
import { encryptPII } from '../common/pii';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const digits = (s: string) => s.replace(/\D/g, '');

interface WoRow {
  id: string;
  protocol: string;
  origin: WorkOrderListItem['origin'];
  title: string;
  description: string | null;
  priority: WorkOrderListItem['priority'];
  status: WorkOrderStatus;
  asset_id: string | null;
  plan_id: string | null;
  plan_due: string | null;
  ticket_id: string | null;
  supplier_id: string | null;
  estimated_cents: string | null;
  approved_cents: string | null;
  approval_level: WorkOrderDetail['approvalLevel'];
  approval_note: string | null;
  blocked_override: string | null;
  scheduled_for: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  accepted_at: Date | null;
  rejection_reason: string | null;
  cancel_reason: string | null;
  warranty_until: string | null;
  in_warranty: boolean;
  rating: number | null;
  checklist: { text: string; done: boolean }[];
  public_notice: boolean;
  created_at: Date;
  asset_name: string | null;
  supplier_name: string | null;
  ticket_protocol: string | null;
}
const WO_SELECT = `
  SELECT w.id, w.protocol::text, w.origin, w.title, w.description, w.priority, w.status, w.asset_id, w.plan_id, w.plan_due::text, w.ticket_id, w.supplier_id,
         w.estimated_cents::text, w.approved_cents::text, w.approval_level, w.approval_note, w.blocked_override, w.scheduled_for, w.started_at, w.completed_at, w.accepted_at,
         w.rejection_reason, w.cancel_reason, w.warranty_until::text, w.in_warranty, w.rating, w.checklist, w.public_notice, w.created_at,
         a.name AS asset_name, s.name AS supplier_name, t.protocol::text AS ticket_protocol
    FROM app.work_orders w LEFT JOIN app.assets a ON a.id = w.asset_id LEFT JOIN app.suppliers s ON s.id = w.supplier_id LEFT JOIN app.tickets t ON t.id = w.ticket_id`;

const toItem = (r: WoRow): WorkOrderListItem => ({
  id: r.id, protocol: Number(r.protocol), origin: r.origin, title: r.title, priority: r.priority, status: r.status, assetName: r.asset_name, supplierName: r.supplier_name,
  estimatedCents: r.estimated_cents === null ? null : Number(r.estimated_cents), scheduledFor: r.scheduled_for?.toISOString() ?? null, planDue: r.plan_due, inWarranty: r.in_warranty,
  ticketProtocol: r.ticket_protocol === null ? null : Number(r.ticket_protocol), createdAt: r.created_at.toISOString(),
});

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private async tx<T>(ctx: RequestContext, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withTenant(ctx, fn);
    } catch (err) {
      mapPgError(err);
    }
  }
  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, type: string, id: string | null, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, ctx, { action, resource: { type, id }, outcome: 'success', diff });
  }
  private async event(tx: pg.PoolClient, ctx: RequestContext, woId: string, kind: string, o: { from?: string; to?: string; note?: string } = {}) {
    await tx.query(`INSERT INTO app.work_order_events (tenant_id, work_order_id, kind, from_status, to_status, actor_user_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [ctx.tenantId, woId, kind, o.from ?? null, o.to ?? null, ctx.userId, o.note ?? null]);
  }

  // ---------- Configuração ----------

  private async loadSettings(tx: pg.PoolClient): Promise<MaintenanceSettings> {
    const r = (await tx.query<{ q: string; m: number; c: string; a: string | null }>(`SELECT quote_threshold_cents::text q, min_quotes m, council_threshold_cents::text c, assembly_ceiling_cents::text a FROM app.maintenance_settings`)).rows[0];
    return r ? { quoteThresholdCents: Number(r.q), minQuotes: r.m, councilThresholdCents: Number(r.c), assemblyCeilingCents: r.a === null ? null : Number(r.a) } : DEFAULT_MAINTENANCE_SETTINGS;
  }
  settings(ctx: RequestContext) {
    return this.tx(ctx, (tx) => this.loadSettings(tx));
  }
  async saveSettings(ctx: RequestContext, s: MaintenanceSettings): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await this.loadSettings(tx);
      await tx.query(
        `INSERT INTO app.maintenance_settings (tenant_id, quote_threshold_cents, min_quotes, council_threshold_cents, assembly_ceiling_cents, updated_by) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id) DO UPDATE SET quote_threshold_cents=$2, min_quotes=$3, council_threshold_cents=$4, assembly_ceiling_cents=$5, updated_by=$6, updated_at=now()`,
        [ctx.tenantId, s.quoteThresholdCents, s.minQuotes, s.councilThresholdCents, s.assemblyCeilingCents, ctx.userId],
      );
      await this.log(tx, ctx, 'maintenance.settings.update', 'maintenance_settings', ctx.tenantId, { before: { ...before }, after: { ...s } });
    });
  }

  // ---------- Fornecedores ----------

  /** Fornecedor com documento próprio vencido não recebe OS nova sem liberação expressa do síndico. */
  private async blocked(tx: pg.PoolClient): Promise<Map<string, string>> {
    const { rows } = await tx.query<{ supplier_id: string; title: string }>(
      `SELECT DISTINCT ON (supplier_id) supplier_id, title FROM app.compliance_documents WHERE supplier_id IS NOT NULL AND ended_at IS NULL AND expires_at < $1::date ORDER BY supplier_id, expires_at`,
      [todayBR()],
    );
    return new Map(rows.map((r) => [r.supplier_id, `${r.title} vencido`]));
  }

  async suppliers(ctx: RequestContext): Promise<SupplierView[]> {
    return this.tx(ctx, async (tx) => {
      const blocked = await this.blocked(tx);
      const { rows } = await tx.query<{ id: string; kind: 'company' | 'individual'; name: string; cnpj: string | null; cpf_masked: string | null; specialties: string[]; email: string | null; phone: string | null; avg: string | null; n: number }>(
        `SELECT s.id, s.kind, s.name, s.cnpj, s.cpf_masked, s.specialties, s.email, s.phone,
                (SELECT round(avg(w.rating),1)::text FROM app.work_orders w WHERE w.supplier_id = s.id AND w.rating IS NOT NULL) AS avg,
                (SELECT count(*)::int FROM app.work_orders w WHERE w.supplier_id = s.id AND w.rating IS NOT NULL) AS n
           FROM app.suppliers s WHERE s.ended_at IS NULL ORDER BY lower(s.name)`,
      );
      return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, document: r.cnpj ?? r.cpf_masked ?? '', specialties: r.specialties, email: r.email, phone: r.phone, ratingAvg: r.avg === null ? null : Number(r.avg), ratingCount: r.n, blocked: blocked.has(r.id), blockReason: blocked.get(r.id) ?? null }));
    });
  }

  async createSupplier(ctx: RequestContext, i: SupplierInput): Promise<{ id: string }> {
    const doc = digits(i.document);
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.suppliers (tenant_id, kind, name, cnpj, cpf_enc, cpf_hash, cpf_masked, specialties, email, phone, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [ctx.tenantId, i.kind, i.name, i.kind === 'company' ? doc : null, i.kind === 'individual' ? encryptPII(doc) : null, i.kind === 'individual' ? cpfHash(doc) : null, i.kind === 'individual' ? maskCPF(doc) : null, i.specialties, i.email, i.phone, i.notes],
      );
      await this.log(tx, ctx, 'maintenance.supplier.create', 'supplier', rows[0]!.id, { after: { kind: i.kind, name: i.name } });
      return rows[0]!;
    });
  }

  async endSupplier(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const open = await tx.query(`SELECT 1 FROM app.work_orders WHERE supplier_id=$1 AND status NOT IN ('accepted','cancelled')`, [id]);
      if (open.rowCount) throw conflict('O fornecedor tem ordens de serviço em andamento');
      const r = await tx.query(`UPDATE app.suppliers SET ended_at=now(), end_reason=$2 WHERE id=$1 AND ended_at IS NULL`, [id, reason]);
      if (!r.rowCount) throw notFound('Fornecedor');
      await this.log(tx, ctx, 'maintenance.supplier.end', 'supplier', id, { after: { reason } });
    });
  }

  // ---------- Ativos ----------

  async assets(ctx: RequestContext): Promise<AssetView[]> {
    const today = todayBR();
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; name: string; category: AssetView['category']; location: string | null; public_visible: boolean; supplier_name: string | null; open: number; next_due: string | null; worst: string | null }>(
        `SELECT a.id, a.name, a.category, a.location, a.public_visible, s.name AS supplier_name,
                (SELECT count(*)::int FROM app.work_orders w WHERE w.asset_id = a.id AND w.status NOT IN ('accepted','cancelled')) AS open,
                (SELECT min(p.next_due)::text FROM app.maintenance_plans p WHERE p.asset_id = a.id AND p.ended_at IS NULL) AS next_due,
                (SELECT CASE WHEN bool_or(d.expires_at < $1::date) THEN 'expired' WHEN bool_or(d.expires_at <= $1::date + 60) THEN 'expiring' ELSE 'valid' END
                   FROM app.compliance_documents d WHERE d.asset_id = a.id AND d.ended_at IS NULL) AS worst
           FROM app.assets a LEFT JOIN app.suppliers s ON s.id = a.default_supplier_id WHERE a.ended_at IS NULL ORDER BY lower(a.name)`,
        [today],
      );
      return rows.map((r) => ({ id: r.id, name: r.name, category: r.category, location: r.location, publicVisible: r.public_visible, defaultSupplierName: r.supplier_name, openOrders: r.open, nextDue: r.next_due, worstDocument: r.worst as DocumentStatus | null }));
    });
  }

  async createAsset(ctx: RequestContext, i: AssetInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(`INSERT INTO app.assets (tenant_id, name, category, location, public_visible, default_supplier_id, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [ctx.tenantId, i.name, i.category, i.location, i.publicVisible, i.defaultSupplierId, i.notes]);
      await this.log(tx, ctx, 'maintenance.asset.create', 'asset', rows[0]!.id, { after: { name: i.name, category: i.category } });
      return rows[0]!;
    });
  }

  async endAsset(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const open = await tx.query(`SELECT 1 FROM app.work_orders WHERE asset_id=$1 AND status NOT IN ('accepted','cancelled')`, [id]);
      if (open.rowCount) throw conflict('O ativo tem ordens de serviço em andamento');
      const r = await tx.query(`UPDATE app.assets SET ended_at=now(), end_reason=$2 WHERE id=$1 AND ended_at IS NULL`, [id, reason]);
      if (!r.rowCount) throw notFound('Ativo');
      await tx.query(`UPDATE app.maintenance_plans SET ended_at=now(), end_reason='Ativo encerrado' WHERE asset_id=$1 AND ended_at IS NULL`, [id]);
      await this.log(tx, ctx, 'maintenance.asset.end', 'asset', id, { after: { reason } });
    });
  }

  // ---------- Planos e geração preventiva ----------

  async plans(ctx: RequestContext): Promise<PlanView[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; asset_id: string; asset_name: string; title: string; interval_unit: PlanView['intervalUnit']; interval_count: number; lead_days: number; next_due: string; supplier_name: string | null }>(
        `SELECT p.id, p.asset_id, a.name AS asset_name, p.title, p.interval_unit, p.interval_count, p.lead_days, p.next_due::text, s.name AS supplier_name
           FROM app.maintenance_plans p JOIN app.assets a ON a.id = p.asset_id LEFT JOIN app.suppliers s ON s.id = coalesce(p.supplier_id, a.default_supplier_id)
          WHERE p.ended_at IS NULL ORDER BY p.next_due`,
      );
      return rows.map((r) => ({ id: r.id, assetId: r.asset_id, assetName: r.asset_name, title: r.title, intervalUnit: r.interval_unit, intervalCount: r.interval_count, leadDays: r.lead_days, nextDue: r.next_due, supplierName: r.supplier_name, upcoming: nextOccurrences(r.next_due, r.interval_unit, r.interval_count, 6) }));
    });
  }

  async createPlan(ctx: RequestContext, i: PlanInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.maintenance_plans (tenant_id, asset_id, title, interval_unit, interval_count, lead_days, next_due, supplier_id, checklist) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [ctx.tenantId, i.assetId, i.title, i.intervalUnit, i.intervalCount, i.leadDays, i.nextDue, i.supplierId, JSON.stringify(i.checklist)],
      );
      await this.log(tx, ctx, 'maintenance.plan.create', 'maintenance_plan', rows[0]!.id, { after: { title: i.title, every: `${i.intervalCount} ${i.intervalUnit}`, nextDue: i.nextDue } });
      return rows[0]!;
    });
  }

  async endPlan(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.maintenance_plans SET ended_at=now(), end_reason=$2 WHERE id=$1 AND ended_at IS NULL`, [id, reason]);
      if (!r.rowCount) throw notFound('Plano');
      await this.log(tx, ctx, 'maintenance.plan.end', 'maintenance_plan', id, { after: { reason } });
    });
  }

  /** Gera as OS preventivas devidas (vencimento − antecedência ≤ hoje). Idempotente por plano+vencimento; "preguiçoso", chamado ao ler. */
  private async generatePreventive(tx: pg.PoolClient, ctx: RequestContext): Promise<number> {
    const today = todayBR();
    const { rows: plans } = await tx.query<{ id: string; asset_id: string; title: string; interval_unit: PlanView['intervalUnit']; interval_count: number; lead_days: number; next_due: string; supplier_id: string | null; checklist: string[]; asset_supplier: string | null }>(
      `SELECT p.id, p.asset_id, p.title, p.interval_unit, p.interval_count, p.lead_days, p.next_due::text, p.supplier_id, p.checklist, a.default_supplier_id AS asset_supplier
         FROM app.maintenance_plans p JOIN app.assets a ON a.id = p.asset_id
        WHERE p.ended_at IS NULL AND p.next_due - p.lead_days <= $1::date FOR UPDATE OF p`,
      [today],
    );
    let created = 0;
    for (const p of plans) {
      const dues = dueOccurrences(p.next_due, p.interval_unit, p.interval_count, p.lead_days, today);
      for (const due of dues) {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO app.work_orders (tenant_id, origin, title, priority, asset_id, plan_id, plan_due, supplier_id, checklist, created_by)
           VALUES ($1,'preventive',$2,'medium',$3,$4,$5,$6,$7,$8) ON CONFLICT (plan_id, plan_due) WHERE plan_id IS NOT NULL DO NOTHING RETURNING id`,
          [ctx.tenantId, p.title, p.asset_id, p.id, due, p.supplier_id ?? p.asset_supplier, JSON.stringify(p.checklist.map((text) => ({ text, done: false }))), ctx.userId],
        );
        if (ins.rowCount) {
          created++;
          await this.event(tx, ctx, ins.rows[0]!.id, 'created', { to: 'draft', note: `Gerada pelo plano para ${due}` });
        }
      }
      const next = addInterval(p.next_due, p.interval_unit, p.interval_count * Math.max(dues.length, 1));
      await tx.query(`UPDATE app.maintenance_plans SET next_due=$2 WHERE id=$1`, [p.id, next]);
    }
    if (created) await this.log(tx, ctx, 'maintenance.preventive.generate', 'work_order', null, { after: { created } });
    return created;
  }

  // ---------- Documentos ----------

  async documents(ctx: RequestContext): Promise<DocumentView[]> {
    const today = todayBR();
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; kind: DocumentView['kind']; title: string; asset_name: string | null; supplier_name: string | null; issued_at: string; expires_at: string }>(
        `SELECT d.id, d.kind, d.title, a.name AS asset_name, s.name AS supplier_name, d.issued_at::text, d.expires_at::text
           FROM app.compliance_documents d LEFT JOIN app.assets a ON a.id = d.asset_id LEFT JOIN app.suppliers s ON s.id = d.supplier_id
          WHERE d.ended_at IS NULL ORDER BY d.expires_at`,
      );
      return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, assetName: r.asset_name, supplierName: r.supplier_name, issuedAt: r.issued_at, expiresAt: r.expires_at, ...documentStatus(r.expires_at, today) }));
    });
  }
  async createDocument(ctx: RequestContext, i: DocumentInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.compliance_documents (tenant_id, kind, title, asset_id, supplier_id, issued_at, expires_at, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [ctx.tenantId, i.kind, i.title, i.assetId, i.supplierId, i.issuedAt, i.expiresAt, i.notes, ctx.userId],
      );
      await this.log(tx, ctx, 'maintenance.document.create', 'compliance_document', rows[0]!.id, { after: { kind: i.kind, expiresAt: i.expiresAt } });
      return rows[0]!;
    });
  }
  async endDocument(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.compliance_documents SET ended_at=now(), end_reason=$2 WHERE id=$1 AND ended_at IS NULL`, [id, reason]);
      if (!r.rowCount) throw notFound('Documento');
      await this.log(tx, ctx, 'maintenance.document.end', 'compliance_document', id, { after: { reason } });
    });
  }

  // ---------- Ordens de serviço ----------

  async workOrders(ctx: RequestContext, f: { status?: string; origin?: string; assetId?: string }): Promise<WorkOrderListItem[]> {
    return this.tx(ctx, async (tx) => {
      await this.generatePreventive(tx, ctx);
      const { rows } = await tx.query<WoRow>(
        `${WO_SELECT} WHERE ($1::text IS NULL OR w.status = $1) AND ($2::text IS NULL OR w.origin = $2) AND ($3::uuid IS NULL OR w.asset_id = $3)
          ORDER BY (w.status IN ('accepted','cancelled')), CASE w.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, w.created_at DESC LIMIT 300`,
        [f.status ?? null, f.origin ?? null, f.assetId ?? null],
      );
      return rows.map(toItem);
    });
  }

  private async load(tx: pg.PoolClient, id: string, lock = false): Promise<WoRow> {
    if (lock) await tx.query(`SELECT 1 FROM app.work_orders WHERE id=$1 FOR UPDATE`, [id]);
    const r = (await tx.query<WoRow>(`${WO_SELECT} WHERE w.id=$1`, [id])).rows[0];
    if (!r) throw notFound('Ordem de serviço');
    return r;
  }

  private async quotes(tx: pg.PoolClient, id: string): Promise<QuoteView[]> {
    const { rows } = await tx.query<{ id: string; supplier_id: string; name: string; amount_cents: string; deadline_days: number; valid_until: string; notes: string | null; selected: boolean }>(
      `SELECT q.id, q.supplier_id, s.name, q.amount_cents::text, q.deadline_days, q.valid_until::text, q.notes, q.selected FROM app.work_order_quotes q JOIN app.suppliers s ON s.id = q.supplier_id WHERE q.work_order_id=$1 ORDER BY q.amount_cents`,
      [id],
    );
    return rows.map((q) => ({ id: q.id, supplierId: q.supplier_id, supplierName: q.name, amountCents: Number(q.amount_cents), deadlineDays: q.deadline_days, validUntil: q.valid_until, notes: q.notes, selected: q.selected }));
  }

  private actionsFor(r: WoRow, roles: RequestContext['roles']): string[] {
    const a: string[] = [];
    const s = r.status;
    if (s === 'draft' || s === 'quoting') a.push('add_quote', 'select_quote', 'submit');
    if (s === 'draft') a.push('start_quotes');
    if (s === 'awaiting_approval' && canApproveWorkOrder(roles)) a.push('approve');
    if (s === 'awaiting_approval') a.push('back_to_quotes');
    if (s === 'approved') a.push('schedule');
    if (s === 'scheduled') a.push('start', 'hold');
    if (s === 'in_progress') a.push('update_checklist', 'hold', 'complete');
    if (s === 'on_hold' || s === 'rejected') a.push('resume');
    if (s === 'completed') a.push('accept', 'reject');
    if (s !== 'accepted' && s !== 'cancelled') a.push('cancel');
    return a;
  }

  async detail(ctx: RequestContext, id: string): Promise<WorkOrderDetail> {
    return this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id);
      const [quotes, settings, ev] = await Promise.all([
        this.quotes(tx, id),
        this.loadSettings(tx),
        tx.query<{ kind: string; from_status: string | null; to_status: string | null; note: string | null; created_at: Date; actor: string | null }>(
          `SELECT e.kind, e.from_status, e.to_status, e.note, e.created_at, u.display_name AS actor FROM app.work_order_events e LEFT JOIN app.users u ON u.id = e.actor_user_id WHERE e.work_order_id=$1 ORDER BY e.created_at, e.id`,
          [id],
        ),
      ]);
      const est = r.estimated_cents === null ? null : Number(r.estimated_cents);
      const selected = quotes.find((q) => q.selected);
      const pre = r.status === 'draft' || r.status === 'quoting' || r.status === 'awaiting_approval';
      return {
        ...toItem(r),
        description: r.description, assetId: r.asset_id, supplierId: r.supplier_id, ticketId: r.ticket_id,
        approvedCents: r.approved_cents === null ? null : Number(r.approved_cents), approvalLevel: r.approval_level, approvalNote: r.approval_note, blockedOverride: r.blocked_override,
        startedAt: r.started_at?.toISOString() ?? null, completedAt: r.completed_at?.toISOString() ?? null, acceptedAt: r.accepted_at?.toISOString() ?? null,
        rejectionReason: r.rejection_reason, cancelReason: r.cancel_reason, warrantyUntil: r.warranty_until, rating: r.rating, checklist: r.checklist, publicNotice: r.public_notice,
        quotes,
        requirement: est === null ? null : approvalRequirement(est, settings),
        blockers: pre ? submitBlockers({ origin: r.origin, estimatedCents: est, quoteCount: quotes.length, hasSelectedQuote: Boolean(selected) }, settings) : [],
        events: ev.rows.map((e) => ({ kind: e.kind, from: e.from_status, to: e.to_status, note: e.note, at: e.created_at.toISOString(), actor: e.actor })),
        actions: this.actionsFor(r, ctx.roles),
      };
    });
  }

  async create(ctx: RequestContext, i: WorkOrderInput): Promise<{ id: string; inWarranty: boolean }> {
    return this.tx(ctx, async (tx) => {
      if (i.ticketId) {
        const t = (await tx.query<{ status: string; type: string }>(`SELECT status, type FROM app.tickets WHERE id=$1`, [i.ticketId])).rows[0];
        if (!t) throw notFound('Chamado');
        if (t.type === 'complaint_neighbor') throw invalid('Reclamação entre vizinhos não vira ordem de serviço');
        if (['resolved', 'closed', 'dismissed'].includes(t.status)) throw invalid('O chamado já está encerrado');
      }
      let supplierId = i.supplierId;
      let inWarranty = false;
      if (i.assetId && i.origin === 'corrective') {
        const w = (await tx.query<{ supplier_id: string }>(`SELECT supplier_id FROM app.work_orders WHERE asset_id=$1 AND status='accepted' AND warranty_until >= $2::date ORDER BY accepted_at DESC LIMIT 1`, [i.assetId, todayBR()])).rows[0];
        if (w) {
          inWarranty = true;
          supplierId ??= w.supplier_id; // sugere o mesmo fornecedor, sem custo
        }
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.work_orders (tenant_id, origin, title, description, priority, asset_id, ticket_id, supplier_id, estimated_cents, public_notice, in_warranty, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [ctx.tenantId, i.origin, i.title, i.description, i.priority, i.assetId, i.ticketId, supplierId, i.estimatedCents, i.publicNotice, inWarranty, ctx.userId],
      );
      await this.event(tx, ctx, rows[0]!.id, 'created', { to: 'draft', note: inWarranty ? 'Ativo em garantia: acione o mesmo fornecedor sem custo' : undefined });
      await this.log(tx, ctx, 'maintenance.work_order.create', 'work_order', rows[0]!.id, { after: { origin: i.origin, title: i.title, ticketId: i.ticketId } });
      if (i.ticketId) await tx.query(`UPDATE app.tickets SET status='in_progress', updated_at=now() WHERE id=$1 AND status IN ('open','waiting_reporter')`, [i.ticketId]);
      return { id: rows[0]!.id, inWarranty };
    });
  }

  private async move(tx: pg.PoolClient, ctx: RequestContext, id: string, to: WorkOrderStatus, sets: string, params: unknown[], note?: string): Promise<WoRow> {
    const r = await this.load(tx, id, true);
    if (!canTransition(r.status, to)) throw conflict(`Não é possível ir de “${WO_STATUS_LABELS[r.status]}” para “${WO_STATUS_LABELS[to]}”`);
    await tx.query(`UPDATE app.work_orders SET status=$2, updated_at=now() ${sets ? ',' + sets : ''} WHERE id=$1`, [id, to, ...params]);
    await this.event(tx, ctx, id, to === 'cancelled' ? 'cancelled' : 'status_changed', { from: r.status, to, note });
    await this.log(tx, ctx, `maintenance.work_order.${to}`, 'work_order', id, { before: { status: r.status }, after: { status: to, note } });
    return r;
  }

  startQuotes(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'quoting', '', [])));
  }

  async addQuote(ctx: RequestContext, id: string, q: QuoteInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (r.status !== 'draft' && r.status !== 'quoting') throw conflict('Só dá para cotar uma OS em rascunho ou em cotação');
      if (q.validUntil < todayBR()) throw invalid('A cotação já venceu');
      const s = await tx.query(`SELECT 1 FROM app.suppliers WHERE id=$1 AND ended_at IS NULL`, [q.supplierId]);
      if (!s.rowCount) throw notFound('Fornecedor');
      await tx.query(`INSERT INTO app.work_order_quotes (tenant_id, work_order_id, supplier_id, amount_cents, deadline_days, valid_until, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [ctx.tenantId, id, q.supplierId, q.amountCents, q.deadlineDays, q.validUntil, q.notes, ctx.userId]);
      if (r.status === 'draft') await tx.query(`UPDATE app.work_orders SET status='quoting', updated_at=now() WHERE id=$1`, [id]);
      await this.event(tx, ctx, id, 'quote_added', { note: `${q.amountCents}` });
      await this.log(tx, ctx, 'maintenance.quote.add', 'work_order', id, { after: { supplierId: q.supplierId, amountCents: q.amountCents } });
    });
  }

  async selectQuote(ctx: RequestContext, id: string, quoteId: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (!['draft', 'quoting', 'awaiting_approval'].includes(r.status)) throw conflict('A cotação não pode mais ser trocada');
      const q = (await tx.query<{ supplier_id: string; amount_cents: string }>(`SELECT supplier_id, amount_cents::text FROM app.work_order_quotes WHERE id=$1 AND work_order_id=$2`, [quoteId, id])).rows[0];
      if (!q) throw notFound('Cotação');
      await tx.query(`UPDATE app.work_order_quotes SET selected=false WHERE work_order_id=$1 AND selected`, [id]);
      await tx.query(`UPDATE app.work_order_quotes SET selected=true WHERE id=$1`, [quoteId]);
      await tx.query(`UPDATE app.work_orders SET supplier_id=$2, estimated_cents=$3, updated_at=now() WHERE id=$1`, [id, q.supplier_id, q.amount_cents]);
      await this.event(tx, ctx, id, 'quote_selected', { note: q.amount_cents });
      await this.log(tx, ctx, 'maintenance.quote.select', 'work_order', id, { after: { quoteId, amountCents: Number(q.amount_cents) } });
    });
  }

  async submit(ctx: RequestContext, id: string, estimatedCents?: number | null): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (r.status !== 'draft' && r.status !== 'quoting') throw conflict('A OS já foi enviada');
      const quotes = await this.quotes(tx, id);
      const sel = quotes.find((x) => x.selected);
      const est = sel ? sel.amountCents : (estimatedCents ?? (r.estimated_cents === null ? null : Number(r.estimated_cents)));
      const blockers = submitBlockers({ origin: r.origin, estimatedCents: est, quoteCount: quotes.length, hasSelectedQuote: Boolean(sel) }, await this.loadSettings(tx));
      if (blockers.length) throw invalid(blockers[0]!);
      await this.move(tx, ctx, id, 'awaiting_approval', 'estimated_cents=$3', [est]);
    });
  }

  backToQuotes(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'quoting', '', [])));
  }

  async approve(ctx: RequestContext, id: string, i: { note: string | null; overrideBlockedSupplier?: string }): Promise<void> {
    if (!canApproveWorkOrder(ctx.roles)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Só o síndico aprova ordens de serviço' });
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (r.status !== 'awaiting_approval') throw conflict('A OS não está aguardando aprovação');
      const est = r.estimated_cents === null ? null : Number(r.estimated_cents);
      const settings = await this.loadSettings(tx);
      let level: WorkOrderDetail['approvalLevel'] = 'syndic';
      if (est !== null) {
        const req = approvalRequirement(est, settings);
        level = req.level;
        const q = await this.quotes(tx, id);
        const blockers = submitBlockers({ origin: r.origin, estimatedCents: est, quoteCount: q.length, hasSelectedQuote: q.some((x) => x.selected) }, settings);
        if (blockers.length) throw invalid(blockers[0]!);
        if (level === 'council' && (i.note ?? '').length < 10) throw invalid('Acima do limite do conselho: registre a aprovação do conselho (mínimo de 10 caracteres)');
        if (level === 'assembly' && (i.note ?? '').length < 10) throw invalid('Acima do teto da convenção: informe a ata da assembleia que aprovou (mínimo de 10 caracteres)');
      }
      let override: string | null = null;
      if (r.supplier_id) {
        const b = (await this.blocked(tx)).get(r.supplier_id);
        if (b) {
          if (!i.overrideBlockedSupplier) throw conflict(`Fornecedor bloqueado: ${b}. Para seguir, o síndico precisa liberar expressamente.`);
          override = i.overrideBlockedSupplier;
        }
      }
      await this.move(tx, ctx, id, 'approved', 'approved_cents=$3, approval_level=$4, approval_note=$5, approved_by=$6, approved_at=now(), blocked_override=$7', [est, level, i.note, ctx.userId, override], i.note ?? undefined);
    });
  }

  async schedule(ctx: RequestContext, id: string, i: { supplierId: string; scheduledFor: string; overrideBlockedSupplier?: string }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const b = (await this.blocked(tx)).get(i.supplierId);
      const r0 = await this.load(tx, id);
      if (b && !i.overrideBlockedSupplier && r0.blocked_override === null) throw conflict(`Fornecedor bloqueado: ${b}. O síndico precisa liberar expressamente.`);
      if (b && i.overrideBlockedSupplier && !canApproveWorkOrder(ctx.roles)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Só o síndico libera fornecedor bloqueado' });
      const sup = await tx.query(`SELECT 1 FROM app.suppliers WHERE id=$1 AND ended_at IS NULL`, [i.supplierId]);
      if (!sup.rowCount) throw notFound('Fornecedor');
      await this.move(tx, ctx, id, 'scheduled', 'supplier_id=$3, scheduled_for=$4, blocked_override=coalesce($5, blocked_override)', [i.supplierId, i.scheduledFor, b ? (i.overrideBlockedSupplier ?? null) : null]);
    });
  }

  start(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'in_progress', 'started_at=coalesce(started_at, now())', [])));
  }
  hold(ctx: RequestContext, id: string, reason: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'on_hold', '', [], reason)));
  }
  resume(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'in_progress', 'rejection_reason=NULL', [])));
  }

  async updateChecklist(ctx: RequestContext, id: string, items: { text: string; done: boolean }[]): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (r.status !== 'in_progress') throw conflict('O checklist só muda com a OS em execução');
      const known = new Set(r.checklist.map((c) => c.text));
      if (items.length !== r.checklist.length || items.some((c) => !known.has(c.text))) throw invalid('O checklist não pode mudar de itens, só marcar o que foi feito');
      await tx.query(`UPDATE app.work_orders SET checklist=$2, updated_at=now() WHERE id=$1`, [id, JSON.stringify(items)]);
      await this.event(tx, ctx, id, 'checklist', { note: `${items.filter((c) => c.done).length}/${items.length}` });
    });
  }

  async complete(ctx: RequestContext, id: string, warrantyDays: number): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      const left = r.checklist.filter((c) => !c.done).length;
      if (r.status === 'in_progress' && left) throw conflict(`Faltam ${left} item(ns) do checklist`);
      const today = todayBR();
      await this.move(tx, ctx, id, 'completed', 'completed_at=now(), warranty_until=$3', [warrantyDays > 0 ? warrantyUntil(today, warrantyDays) : null]);
    });
  }

  async accept(ctx: RequestContext, id: string, i: { rating: number; comment: string | null }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.move(tx, ctx, id, 'accepted', 'accepted_at=now(), rating=$3, rating_comment=$4', [i.rating, i.comment]);
      if (r.ticket_id) {
        const t = (await tx.query<{ status: string }>(`SELECT status FROM app.tickets WHERE id=$1 FOR UPDATE`, [r.ticket_id])).rows[0];
        if (t && !['resolved', 'closed', 'dismissed'].includes(t.status)) {
          await tx.query(`UPDATE app.tickets SET status='resolved', resolved_at=coalesce(resolved_at, now()), updated_at=now() WHERE id=$1`, [r.ticket_id]);
          await tx.query(`INSERT INTO app.ticket_events (tenant_id, ticket_id, kind, from_status, to_status, actor_user_id, note, visible_to_reporter) VALUES ($1,$2,'status_changed',$3,'resolved',$4,$5,true)`, [ctx.tenantId, r.ticket_id, t.status, ctx.userId, 'Serviço concluído e aceito pela administração']);
          await this.log(tx, ctx, 'ticket.status', 'ticket', r.ticket_id, { before: { status: t.status }, after: { status: 'resolved', viaWorkOrder: id } });
        }
      }
    });
  }
  reject(ctx: RequestContext, id: string, reason: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'rejected', 'rejection_reason=$3', [reason], reason)));
  }
  cancel(ctx: RequestContext, id: string, reason: string) {
    return this.tx(ctx, async (tx) => void (await this.move(tx, ctx, id, 'cancelled', 'cancel_reason=$3', [reason], reason)));
  }

  // ---------- Painel e área pública ----------

  async kpis(ctx: RequestContext): Promise<MaintenanceKpis> {
    const today = todayBR();
    return this.tx(ctx, async (tx) => {
      await this.generatePreventive(tx, ctx);
      const k = (
        await tx.query<{ open: number; aw: number; od: number; ex: number; ing: number; c30: number; avg: string | null }>(
          `SELECT (SELECT count(*)::int FROM app.work_orders WHERE status NOT IN ('accepted','cancelled')) AS open,
                  (SELECT count(*)::int FROM app.work_orders WHERE status='awaiting_approval') AS aw,
                  (SELECT count(*)::int FROM app.work_orders WHERE origin='preventive' AND plan_due < $1::date AND status NOT IN ('completed','accepted','cancelled')) AS od,
                  (SELECT count(*)::int FROM app.compliance_documents WHERE ended_at IS NULL AND expires_at < $1::date) AS ex,
                  (SELECT count(*)::int FROM app.compliance_documents WHERE ended_at IS NULL AND expires_at >= $1::date AND expires_at <= $1::date + 60) AS ing,
                  (SELECT count(*)::int FROM app.work_orders WHERE completed_at > now() - interval '30 days') AS c30,
                  (SELECT round(avg(rating),1)::text FROM app.work_orders WHERE rating IS NOT NULL) AS avg`,
          [today],
        )
      ).rows[0]!;
      return { openOrders: k.open, awaitingApproval: k.aw, overduePreventive: k.od, documentsExpired: k.ex, documentsExpiring: k.ing, completed30d: k.c30, avgRating: k.avg === null ? null : Number(k.avg) };
    });
  }

  /** Para o morador: só áreas comuns marcadas como públicas, sem fornecedor nem valores. */
  async publicList(ctx: RequestContext): Promise<PublicMaintenance[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; title: string; asset_name: string; status: WorkOrderStatus; scheduled_for: Date | null }>(
        `SELECT w.id, w.title, coalesce(a.name, 'Áreas comuns') AS asset_name, w.status, w.scheduled_for FROM app.work_orders w LEFT JOIN app.assets a ON a.id = w.asset_id
          WHERE (a.public_visible OR w.public_notice) AND w.status IN ('scheduled','in_progress','on_hold') ORDER BY w.scheduled_for NULLS LAST LIMIT 50`,
      );
      return rows.map((r) => ({ id: r.id, title: r.title, assetName: r.asset_name, status: r.status, scheduledFor: r.scheduled_for?.toISOString() ?? null }));
    });
  }

  // ---------- OS atribuída (prestador ou zelador com login) ----------

  /** Quem pode receber a OS: membros do condomínio com papel de executante. */
  async assigneeOptions(ctx: RequestContext, id: string): Promise<{ current: AssigneeOption | null; options: AssigneeOption[] }> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ user_id: string; name: string; roles: Role[] }>(
        `SELECT m.user_id, u.display_name AS name, m.roles FROM app.memberships m JOIN app.users u ON u.id = m.user_id
          WHERE m.tenant_id=$1 AND m.status='active' AND m.roles && $2::text[] ORDER BY u.display_name`,
        [ctx.tenantId, [...ASSIGNEE_ROLES]],
      );
      const options = rows.map((r) => ({ userId: r.user_id, name: r.name, roles: r.roles }));
      const cur = (await tx.query<{ assignee_user_id: string | null }>(`SELECT assignee_user_id FROM app.work_orders WHERE id=$1`, [id])).rows[0];
      if (!cur) throw notFound('Ordem de serviço');
      let current = options.find((o) => o.userId === cur.assignee_user_id) ?? null;
      if (!current && cur.assignee_user_id) {
        const u = (await tx.query<{ display_name: string }>(`SELECT display_name FROM app.users WHERE id=$1`, [cur.assignee_user_id])).rows[0];
        current = { userId: cur.assignee_user_id, name: u?.display_name ?? 'Usuário', roles: [] };
      }
      return { current, options };
    });
  }

  async assign(ctx: RequestContext, id: string, userId: string | null): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await this.load(tx, id, true);
      if (['accepted', 'cancelled'].includes(r.status)) throw conflict('A OS já foi encerrada');
      if (userId) {
        const ok = await tx.query(`SELECT 1 FROM app.memberships WHERE tenant_id=$1 AND user_id=$2 AND status='active' AND roles && $3::text[]`, [ctx.tenantId, userId, [...ASSIGNEE_ROLES]]);
        if (!ok.rowCount) throw invalid('Escolha um prestador ou zelador com acesso ao condomínio');
      }
      await tx.query(`UPDATE app.work_orders SET assignee_user_id=$2, updated_at=now() WHERE id=$1`, [id, userId]);
      await this.event(tx, ctx, id, userId ? 'assigned' : 'unassigned');
      await this.log(tx, ctx, userId ? 'maintenance.work_order.assign' : 'maintenance.work_order.unassign', 'work_order', id, { after: { assigneeUserId: userId } });
    });
  }

  private async mine(tx: pg.PoolClient, ctx: RequestContext, id: string): Promise<WoRow> {
    const r = await this.load(tx, id, true).catch(() => null);
    const owner = r ? (await tx.query<{ assignee_user_id: string | null }>(`SELECT assignee_user_id FROM app.work_orders WHERE id=$1`, [id])).rows[0]?.assignee_user_id : null;
    if (!r || owner !== ctx.userId) throw notFound('Ordem de serviço'); // não revela que a OS existe
    return r;
  }

  async assignedList(ctx: RequestContext): Promise<AssignedWorkOrder[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<WoRow>(`${WO_SELECT} WHERE w.assignee_user_id=$1 AND w.status IN ('approved','scheduled','in_progress','on_hold','rejected','completed') ORDER BY (w.status='completed'), w.scheduled_for NULLS LAST, w.created_at`, [ctx.userId]);
      const open = new Set((await tx.query<{ work_order_id: string }>(`SELECT work_order_id FROM app.work_order_visits WHERE user_id=$1 AND left_at IS NULL`, [ctx.userId])).rows.map((v) => v.work_order_id));
      return rows.map((r) => this.toAssigned(r, [], [], open.has(r.id)));
    });
  }

  private toAssigned(r: WoRow, notes: AssignedWorkOrder['notes'], visits: AssignedWorkOrder['visits'], onSite: boolean): AssignedWorkOrder {
    return { id: r.id, protocol: Number(r.protocol), title: r.title, description: r.description, priority: r.priority, status: r.status, assetName: r.asset_name, scheduledFor: r.scheduled_for?.toISOString() ?? null, checklist: r.checklist, notes, visits, onSite };
  }

  async assignedDetail(ctx: RequestContext, id: string): Promise<AssignedWorkOrder> {
    return this.tx(ctx, async (tx) => {
      const r = await this.mine(tx, ctx, id);
      const ev = await tx.query<{ created_at: Date; kind: string; to_status: string | null; note: string | null; name: string | null }>(
        `SELECT e.created_at, e.kind, e.to_status, e.note, u.display_name AS name FROM app.work_order_events e LEFT JOIN app.users u ON u.id = e.actor_user_id
          WHERE e.work_order_id=$1 AND e.kind IN ('comment','status_changed','checklist','assigned') ORDER BY e.created_at DESC LIMIT 50`,
        [id],
      );
      const vs = (await tx.query<{ arrived_at: Date; left_at: Date | null }>(`SELECT arrived_at, left_at FROM app.work_order_visits WHERE work_order_id=$1 AND user_id=$2 ORDER BY arrived_at DESC LIMIT 20`, [id, ctx.userId])).rows;
      return this.toAssigned(r, ev.rows.map((e) => ({ at: e.created_at.toISOString(), actor: e.name, kind: e.kind, text: describeWorkOrderEvent({ kind: e.kind, to: e.to_status, note: e.note }) })), vs.map((v) => ({ arrivedAt: v.arrived_at.toISOString(), leftAt: v.left_at?.toISOString() ?? null })), vs.some((v) => !v.left_at));
    });
  }

  assignedStart(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
      await this.move(tx, ctx, id, 'in_progress', 'started_at=coalesce(started_at, now())', []);
    });
  }
  assignedHold(ctx: RequestContext, id: string, reason: string) {
    return this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
      await this.move(tx, ctx, id, 'on_hold', '', [], reason);
    });
  }
  assignedResume(ctx: RequestContext, id: string) {
    return this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
      await this.move(tx, ctx, id, 'in_progress', 'rejection_reason=NULL', []);
    });
  }
  async assignedChecklist(ctx: RequestContext, id: string, items: { text: string; done: boolean }[]) {
    await this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
    });
    return this.updateChecklist(ctx, id, items);
  }
  async assignedNote(ctx: RequestContext, id: string, note: string) {
    await this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
      await this.event(tx, ctx, id, 'comment', { note });
      await this.log(tx, ctx, 'maintenance.work_order.comment', 'work_order', id);
    });
  }
  async assignedComplete(ctx: RequestContext, id: string, warrantyDays: number) {
    await this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
    });
    await this.complete(ctx, id, warrantyDays);
    // Concluir encerra a visita aberta: ninguém fica "no local" de uma OS pronta.
    await this.tx(ctx, async (tx) => {
      await tx.query(`UPDATE app.work_order_visits SET left_at = greatest(now(), arrived_at) WHERE tenant_id=$1 AND work_order_id=$2 AND user_id=$3 AND left_at IS NULL`, [ctx.tenantId, id, ctx.userId]);
    });
  }

  private static hhmm(iso: string): string {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }

  /** Chegada ao local. O horário pode vir do aparelho (feito sem sinal). Sem geolocalização. */
  async assignedArrive(ctx: RequestContext, id: string, at?: string): Promise<void> {
    const m = visitMoment(at);
    if (!m.ok) throw invalid(m.message);
    await this.tx(ctx, async (tx) => {
      const r = await this.mine(tx, ctx, id);
      if (!ASSIGNEE_ACTIVE_STATUSES.includes(r.status)) throw conflict('A OS não está em fase de visita');
      const ins = await tx.query(`INSERT INTO app.work_order_visits (tenant_id, work_order_id, user_id, arrived_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [ctx.tenantId, id, ctx.userId, m.iso]);
      if (!ins.rowCount) throw conflict('Você já registrou a chegada nesta OS');
      await this.event(tx, ctx, id, 'comment', { note: `Chegou ao local às ${MaintenanceService.hhmm(m.iso)}` });
      await this.log(tx, ctx, 'maintenance.work_order.arrive', 'work_order', id);
    });
  }

  async assignedLeave(ctx: RequestContext, id: string, at?: string): Promise<void> {
    const m = visitMoment(at);
    if (!m.ok) throw invalid(m.message);
    await this.tx(ctx, async (tx) => {
      await this.mine(tx, ctx, id);
      const v = (await tx.query<{ id: string; arrived_at: Date }>(`SELECT id, arrived_at FROM app.work_order_visits WHERE tenant_id=$1 AND work_order_id=$2 AND user_id=$3 AND left_at IS NULL FOR UPDATE`, [ctx.tenantId, id, ctx.userId])).rows[0];
      if (!v) throw conflict('Você não registrou a chegada nesta OS');
      const left = Math.max(Date.parse(m.iso), v.arrived_at.getTime());
      await tx.query(`UPDATE app.work_order_visits SET left_at=$2 WHERE id=$1`, [v.id, new Date(left).toISOString()]);
      await this.event(tx, ctx, id, 'comment', { note: `Saiu do local às ${MaintenanceService.hhmm(new Date(left).toISOString())} (${formatDuration(left - v.arrived_at.getTime())} no local)` });
      await this.log(tx, ctx, 'maintenance.work_order.leave', 'work_order', id);
    });
  }

  /**
   * Execução idempotente para o que o app de campo reenvia depois de ficar sem sinal: a mesma chave nunca roda duas vezes.
   * Falha libera a chave (nova tentativa roda de novo); "em andamento" há menos de 2 minutos devolve conflito.
   */
  async once<T>(ctx: RequestContext, key: string | undefined, fn: () => Promise<T>): Promise<T | undefined> {
    if (!key) return fn();
    if (!idempotencyKeySchema.safeParse(key).success) throw invalid('Chave de idempotência inválida');
    const state = await this.tx(ctx, async (tx) => {
      const ins = await tx.query(`INSERT INTO app.field_actions (tenant_id, user_id, key) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING key`, [ctx.tenantId, ctx.userId, key]);
      if (ins.rowCount) return 'run' as const;
      const cur = (await tx.query<{ status: string; busy: boolean }>(`SELECT status, (status='pending' AND updated_at > now() - interval '2 minutes') AS busy FROM app.field_actions WHERE tenant_id=$1 AND user_id=$2 AND key=$3 FOR UPDATE`, [ctx.tenantId, ctx.userId, key])).rows[0]!;
      if (cur.status === 'done') return 'skip' as const;
      if (cur.busy) return 'busy' as const;
      await tx.query(`UPDATE app.field_actions SET status='pending', updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND key=$3`, [ctx.tenantId, ctx.userId, key]);
      return 'run' as const;
    });
    if (state === 'skip') return undefined;
    if (state === 'busy') throw conflict('Esta ação ainda está sendo processada');
    const mark = (status: 'done' | 'failed') => this.tx(ctx, async (tx) => void (await tx.query(`UPDATE app.field_actions SET status=$4, updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND key=$3`, [ctx.tenantId, ctx.userId, key, status])));
    try {
      const r = await fn();
      await mark('done');
      return r;
    } catch (e) {
      await mark('failed');
      throw e;
    }
  }
}
