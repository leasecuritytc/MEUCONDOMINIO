import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  REPORT_KIND_LABELS,
  findPiiKeys,
  sectionsFor,
  type PlatformDashboard,
  type PlatformReportRequestView,
  type ReportContent,
  type ReportDocumentSummary,
  type ReportDocumentView,
  type ReportGenerateInput,
  type ReportKind,
  type ReportRequestInput,
  type ReportRequestView,
  type ReportStatus,
} from '@s3c/contracts';
import { canonicalJSON } from '@s3c/contracts/audit';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { sha256 } from '../common/crypto';
import { DbService } from '../db/db.service';
import type { PlatformActor } from '../platform/admins.service';
import type { RequestContext } from '../tenancy/request-context';
import { collectSections } from './collect';

interface RequestRow {
  id: string;
  tenant_id: string;
  tenant_name?: string;
  kind: ReportKind;
  purpose: string;
  period_from: string;
  period_to: string;
  status: ReportStatus;
  requested_at: Date;
  requested_by_name: string;
  closed_at: Date | null;
  close_note: string | null;
  documents?: string;
}

const toView = (r: RequestRow): ReportRequestView => ({
  id: r.id,
  kind: r.kind,
  purpose: r.purpose,
  periodFrom: r.period_from,
  periodTo: r.period_to,
  status: r.status,
  requestedAt: r.requested_at.toISOString(),
  requestedByName: r.requested_by_name,
  closedAt: r.closed_at?.toISOString() ?? null,
  closeNote: r.close_note,
});

const REQUEST_COLS = `r.id, r.tenant_id, r.kind, r.purpose, to_char(r.period_from, 'YYYY-MM-DD') AS period_from, to_char(r.period_to, 'YYYY-MM-DD') AS period_to,
  r.status, r.requested_at, u.display_name AS requested_by_name, r.closed_at, r.close_note`;

const NOT_FOUND = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Solicitação não encontrada' });
const platformAuditActor = (a: PlatformActor, tenantId: string | null): AuditActor => ({ tenantId, userId: a.userId, roles: ['platform_admin'], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId });

/**
 * Relatórios e documentação sob solicitação (ADR-0022).
 * Lado do condomínio: solicita, acompanha e cancela. Nunca vê o documento.
 * Lado do superadmin: lista, gera (instantâneo imutável com hash), lê e encerra.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Condomínio ----------

  async open(ctx: RequestContext, input: ReportRequestInput): Promise<ReportRequestView> {
    return this.db.withTenant(ctx, async (tx) => {
      const pending = await tx.query(`SELECT 1 FROM app.report_requests WHERE status IN ('requested', 'in_progress')`);
      if ((pending.rowCount ?? 0) >= 5) {
        throw new ConflictException({ code: 'CONFLICT', message: 'Já existem 5 solicitações em aberto. Aguarde a entrega ou cancele alguma.' });
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.report_requests (tenant_id, kind, purpose, period_from, period_to, requested_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [ctx.tenantId, input.kind, input.purpose, input.periodFrom, input.periodTo, ctx.userId],
      );
      const id = rows[0]!.id;
      await this.audit.record(tx, ctx, { action: 'report.request', resource: { type: 'report_request', id }, outcome: 'success', diff: { after: { kind: input.kind, periodFrom: input.periodFrom, periodTo: input.periodTo } } });
      const r = await tx.query<RequestRow>(`SELECT ${REQUEST_COLS} FROM app.report_requests r JOIN app.users u ON u.id = r.requested_by WHERE r.id = $1`, [id]);
      return toView(r.rows[0]!);
    });
  }

  async mine(ctx: RequestContext): Promise<ReportRequestView[]> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query<RequestRow>(`SELECT ${REQUEST_COLS} FROM app.report_requests r JOIN app.users u ON u.id = r.requested_by ORDER BY r.requested_at DESC LIMIT 100`);
      return rows.map(toView);
    });
  }

  async cancel(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE app.report_requests SET status = 'cancelled', closed_at = now(), close_note = $2 WHERE id = $1 AND status = 'requested'`,
        [id, reason],
      );
      if (!rowCount) throw new ConflictException({ code: 'CONFLICT', message: 'Só é possível cancelar enquanto a solicitação não entrou em preparação.' });
      await this.audit.record(tx, ctx, { action: 'report.cancel', resource: { type: 'report_request', id }, outcome: 'success', diff: { after: { reason } } });
    });
  }

  // ---------- Superadmin ----------

  async platformRequests(status?: string): Promise<PlatformReportRequestView[]> {
    const st = status && ['requested', 'in_progress', 'delivered', 'rejected', 'cancelled', 'open'].includes(status) ? status : 'open';
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<RequestRow>(
        `SELECT ${REQUEST_COLS}, t.legal_name AS tenant_name,
                (SELECT count(*) FROM app.report_documents d WHERE d.tenant_id = r.tenant_id AND d.request_id = r.id) AS documents
         FROM app.report_requests r JOIN app.users u ON u.id = r.requested_by JOIN app.tenants t ON t.id = r.tenant_id
         WHERE ($1 = 'open' AND r.status IN ('requested', 'in_progress')) OR r.status = $1
         ORDER BY r.requested_at ${st === 'open' ? 'ASC' : 'DESC'} LIMIT 300`,
        [st],
      );
      return rows.map((r) => ({ ...toView(r), tenantId: r.tenant_id, tenantName: r.tenant_name!, documents: Number(r.documents ?? 0) }));
    });
  }

  async start(a: PlatformActor, id: string): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<{ tenant_id: string }>(
        `UPDATE app.report_requests SET status = 'in_progress', handled_by = $2 WHERE id = $1 AND status = 'requested' RETURNING tenant_id`,
        [id, a.userId],
      );
      if (!rows[0]) throw new ConflictException({ code: 'CONFLICT', message: 'A solicitação não está aguardando.' });
      await this.audit.record(tx, platformAuditActor(a, rows[0].tenant_id), { action: 'report.start', resource: { type: 'report_request', id }, outcome: 'success' });
    });
  }

  async close(a: PlatformActor, id: string, outcome: 'delivered' | 'rejected', note: string): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      const cur = await tx.query<{ tenant_id: string; status: ReportStatus; docs: string }>(
        `SELECT r.tenant_id, r.status, (SELECT count(*) FROM app.report_documents d WHERE d.tenant_id = r.tenant_id AND d.request_id = r.id) AS docs
         FROM app.report_requests r WHERE r.id = $1 FOR UPDATE OF r`,
        [id],
      );
      const r = cur.rows[0];
      if (!r) throw NOT_FOUND();
      if (!['requested', 'in_progress'].includes(r.status)) throw new ConflictException({ code: 'CONFLICT', message: 'A solicitação já foi encerrada.' });
      if (outcome === 'delivered' && Number(r.docs) === 0) {
        throw new BadRequestException({ code: 'VALIDATION', message: 'Gere o documento antes de marcar como entregue.' });
      }
      await tx.query(`UPDATE app.report_requests SET status = $2, closed_at = now(), close_note = $3, handled_by = $4 WHERE id = $1`, [id, outcome, note, a.userId]);
      await this.audit.record(tx, platformAuditActor(a, r.tenant_id), { action: `report.${outcome === 'delivered' ? 'deliver' : 'reject'}`, resource: { type: 'report_request', id }, outcome: 'success', diff: { after: { note } } });
    });
  }

  /**
   * Gera o documento: coleta na transação do condomínio (RLS) e grava o instantâneo imutável,
   * com hash SHA-256 do JSON canônico, na transação da plataforma junto com a auditoria.
   */
  async generate(a: PlatformActor, input: ReportGenerateInput): Promise<{ id: string; contentSha256: string }> {
    const meta = await this.db.withPlatform(async (tx) => {
      const t = await tx.query<{ legal_name: string; cnpj: string; status: string }>(`SELECT legal_name, cnpj, status FROM app.tenants WHERE id = $1`, [input.tenantId]);
      if (!t.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Condomínio não encontrado' });
      let purpose: string | null = null;
      if (input.requestId) {
        const r = await tx.query<{ status: ReportStatus; purpose: string; kind: ReportKind }>(`SELECT status, purpose, kind FROM app.report_requests WHERE tenant_id = $1 AND id = $2`, [input.tenantId, input.requestId]);
        if (!r.rows[0]) throw NOT_FOUND();
        if (!['requested', 'in_progress'].includes(r.rows[0].status)) throw new ConflictException({ code: 'CONFLICT', message: 'A solicitação já foi encerrada.' });
        purpose = r.rows[0].purpose;
      }
      const me = await tx.query<{ display_name: string }>(`SELECT display_name FROM app.users WHERE id = $1`, [a.userId]);
      return { tenant: t.rows[0], purpose, generatedBy: me.rows[0]?.display_name ?? 'Superadmin' };
    });

    const period = { from: input.periodFrom, to: input.periodTo };
    const sections = await this.db.withTenant({ tenantId: input.tenantId, userId: a.userId }, (tx) => collectSections(tx, sectionsFor(input.kind), period));
    const content: ReportContent = {
      version: 1,
      tenant: { id: input.tenantId, legalName: meta.tenant.legal_name, cnpj: meta.tenant.cnpj },
      kind: input.kind,
      period,
      generatedAt: new Date().toISOString(),
      generatedBy: meta.generatedBy,
      purpose: meta.purpose,
      sections,
      notes: [
        `${REPORT_KIND_LABELS[input.kind].title}. Datas no fuso de Brasília.`,
        'Somente dados agregados: o documento não traz nome, CPF, e-mail, telefone ou placa de ninguém.',
        'Instantâneo gerado pela SECURITY3C a partir dos registros da plataforma; o hash abaixo comprova que o conteúdo não foi alterado.',
      ],
    };
    const pii = findPiiKeys(content);
    if (pii.length) throw new Error(`relatório com campo pessoal: ${pii.join(', ')}`); // defesa: nunca deveria acontecer

    const text = canonicalJSON(content);
    const hash = sha256(text);
    return this.db.withPlatform(async (tx) => {
      if (input.requestId) {
        // Gerar coloca a solicitação em preparação (se ainda estava aguardando).
        await tx.query(`UPDATE app.report_requests SET status = 'in_progress', handled_by = $3 WHERE tenant_id = $1 AND id = $2 AND status = 'requested'`, [input.tenantId, input.requestId, a.userId]);
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.report_documents (tenant_id, request_id, kind, period_from, period_to, content, content_sha256, generated_by)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING id`,
        [input.tenantId, input.requestId ?? null, input.kind, input.periodFrom, input.periodTo, text, hash, a.userId],
      );
      const id = rows[0]!.id;
      await this.audit.record(tx, platformAuditActor(a, input.tenantId), {
        action: 'report.generate',
        resource: { type: 'report_document', id },
        outcome: 'success',
        diff: { after: { kind: input.kind, periodFrom: input.periodFrom, periodTo: input.periodTo, requestId: input.requestId ?? null, sha256: hash } },
      });
      return { id, contentSha256: hash };
    });
  }

  async documents(tenantId?: string): Promise<ReportDocumentSummary[]> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query(
        `SELECT d.id, d.tenant_id, t.legal_name, d.request_id, d.kind, to_char(d.period_from, 'YYYY-MM-DD') AS period_from, to_char(d.period_to, 'YYYY-MM-DD') AS period_to,
                d.generated_at, u.display_name AS generated_by_name, d.content_sha256
         FROM app.report_documents d JOIN app.tenants t ON t.id = d.tenant_id JOIN app.users u ON u.id = d.generated_by
         WHERE $1::uuid IS NULL OR d.tenant_id = $1 ORDER BY d.generated_at DESC LIMIT 200`,
        [tenantId ?? null],
      );
      return rows.map(this.summary);
    });
  }

  private summary = (r: Record<string, unknown>): ReportDocumentSummary => ({
    id: r.id as string,
    tenantId: r.tenant_id as string,
    tenantName: r.legal_name as string,
    requestId: (r.request_id as string | null) ?? null,
    kind: r.kind as ReportKind,
    periodFrom: r.period_from as string,
    periodTo: r.period_to as string,
    generatedAt: (r.generated_at as Date).toISOString(),
    generatedByName: r.generated_by_name as string,
    contentSha256: r.content_sha256 as string,
  });

  /** Leitura do documento: só o superadmin; cada abertura fica na auditoria do condomínio. */
  async document(a: PlatformActor, id: string): Promise<ReportDocumentView> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query(
        `SELECT d.id, d.tenant_id, t.legal_name, d.request_id, d.kind, to_char(d.period_from, 'YYYY-MM-DD') AS period_from, to_char(d.period_to, 'YYYY-MM-DD') AS period_to,
                d.generated_at, u.display_name AS generated_by_name, d.content_sha256, d.content
         FROM app.report_documents d JOIN app.tenants t ON t.id = d.tenant_id JOIN app.users u ON u.id = d.generated_by WHERE d.id = $1`,
        [id],
      );
      const r = rows[0];
      if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Documento não encontrado' });
      await this.audit.record(tx, platformAuditActor(a, r.tenant_id as string), { action: 'report.view', resource: { type: 'report_document', id }, outcome: 'success' });
      return { ...this.summary(r), content: r.content as ReportContent };
    });
  }

  // ---------- Dashboard ----------

  async dashboard(): Promise<PlatformDashboard> {
    return this.db.withPlatform(async (tx) => {
      const per = await tx.query<{
        id: string;
        legal_name: string;
        status: string;
        contracted_units: number;
        units: string;
        tickets: string;
        wos: string;
        overdue_cents: string;
        reports: string;
      }>(
        `SELECT t.id, t.legal_name, t.status, t.contracted_units,
           (SELECT count(*) FROM app.units x WHERE x.tenant_id = t.id AND x.ended_at IS NULL) AS units,
           (SELECT count(*) FROM app.tickets x WHERE x.tenant_id = t.id AND x.status NOT IN ('resolved', 'closed', 'dismissed')) AS tickets,
           (SELECT count(*) FROM app.work_orders x WHERE x.tenant_id = t.id AND x.status NOT IN ('completed', 'accepted', 'rejected', 'cancelled')) AS wos,
           (SELECT coalesce(sum(amount_cents), 0) FROM app.charges x WHERE x.tenant_id = t.id AND x.status = 'overdue') AS overdue_cents,
           (SELECT count(*) FROM app.report_requests x WHERE x.tenant_id = t.id AND x.status IN ('requested', 'in_progress')) AS reports
         FROM app.tenants t ORDER BY t.legal_name LIMIT 1000`,
      );
      const g = (
        await tx.query<Record<string, string>>(
          `SELECT
             (SELECT count(*) FROM app.people WHERE ended_at IS NULL AND anonymized_at IS NULL) AS people,
             (SELECT count(*) FROM app.charges WHERE status = 'overdue') AS overdue_charges,
             (SELECT coalesce(sum(paid_cents), 0) FROM app.charges WHERE status IN ('received', 'received_late', 'confirmed')
                AND date_trunc('month', paid_at AT TIME ZONE 'America/Sao_Paulo') = date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')) AS received_month,
             (SELECT count(*) FROM app.data_subject_requests WHERE status IN ('open', 'in_review')) AS lgpd,
             (SELECT count(*) FROM app.security_incidents WHERE status <> 'closed') AS incidents,
             (SELECT count(*) FROM app.platform_admins WHERE level = 'admin' AND revoked_at IS NULL) AS admins`,
        )
      ).rows[0]!;
      const rows = per.rows.map((r) => ({
        tenantId: r.id,
        legalName: r.legal_name,
        status: r.status,
        contractedUnits: r.contracted_units,
        activeUnits: Number(r.units),
        openTickets: Number(r.tickets),
        openWorkOrders: Number(r.wos),
        overdueCents: Number(r.overdue_cents),
        pendingReportRequests: Number(r.reports),
      }));
      const byStatus: Record<string, number> = {};
      for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((acc, r) => acc + f(r), 0);
      return {
        generatedAt: new Date().toISOString(),
        tenants: { total: rows.length, byStatus, contractedUnits: sum((r) => (r.status === 'cancelled' ? 0 : r.contractedUnits)) },
        totals: {
          activeUnits: sum((r) => r.activeUnits),
          activePeople: Number(g.people),
          openTickets: sum((r) => r.openTickets),
          openWorkOrders: sum((r) => r.openWorkOrders),
          overdueCharges: Number(g.overdue_charges),
          overdueCents: sum((r) => r.overdueCents),
          receivedMonthCents: Number(g.received_month),
          pendingReportRequests: sum((r) => r.pendingReportRequests),
          openLgpdRequests: Number(g.lgpd),
          openIncidents: Number(g.incidents),
          activePlatformAdmins: Number(g.admins),
        },
        perTenant: rows,
      };
    });
  }
}

