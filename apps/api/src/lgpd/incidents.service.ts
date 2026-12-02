import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { incidentCloseBlockers, incidentDeadline, RISK_LABELS, renderAnpdReport, suggestRisk, type IncidentEvent, type IncidentView } from '@s3c/contracts';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Incidente não encontrado' });

interface Row {
  id: string; number: number; title: string; description: string; occurred_at: Date | null; aware_at: Date; nature: IncidentView['nature']; data_categories: IncidentView['dataCategories']; subjects: IncidentView['subjects'];
  affected_count: number | null; cause: string | null; consequences: string | null; containment: string; status: IncidentView['status']; risk_level: IncidentView['riskLevel']; relevant_risk: boolean | null; justification: string | null;
  dpo_name: string | null; dpo_contact: string | null; deadline_at: Date | null; anpd_protocol: string | null; anpd_reported_at: Date | null; anpd_delay_reason: string | null; subjects_notified_at: Date | null;
  subjects_notified_via: string | null; closed_at: Date | null; closure_reason: string | null; created_at: Date;
}
const iso = (d: Date | null) => d?.toISOString() ?? null;
const toView = (r: Row, now = Date.now()): IncidentView => ({
  id: r.id, number: r.number, title: r.title, description: r.description, occurredAt: iso(r.occurred_at), awareAt: r.aware_at.toISOString(), nature: r.nature, dataCategories: r.data_categories, subjects: r.subjects,
  affectedCount: r.affected_count, cause: r.cause, consequences: r.consequences, containment: r.containment, status: r.status, riskLevel: r.risk_level, relevantRisk: r.relevant_risk, justification: r.justification,
  dpoName: r.dpo_name, dpoContact: r.dpo_contact, deadlineAt: iso(r.deadline_at),
  // Vencido: risco relevante, prazo passou e a ANPD ainda não foi comunicada.
  deadlineOverdue: !!r.deadline_at && r.status !== 'closed' && !r.anpd_reported_at && r.deadline_at.getTime() < now,
  anpdProtocol: r.anpd_protocol, anpdReportedAt: iso(r.anpd_reported_at), anpdDelayReason: r.anpd_delay_reason, subjectsNotifiedAt: iso(r.subjects_notified_at), subjectsNotifiedVia: r.subjects_notified_via,
  closedAt: iso(r.closed_at), closureReason: r.closure_reason, createdAt: r.created_at.toISOString(),
  suggestion: suggestRisk({ nature: r.nature, dataCategories: r.data_categories, affectedCount: r.affected_count, subjects: r.subjects }),
});
const COLS = `id, number, title, description, occurred_at, aware_at, nature, data_categories, subjects, affected_count, cause, consequences, containment, status, risk_level, relevant_risk, justification,
  dpo_name, dpo_contact, deadline_at, anpd_protocol, anpd_reported_at, anpd_delay_reason, subjects_notified_at, subjects_notified_via, closed_at, closure_reason, created_at`;

@Injectable()
export class IncidentsService {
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
  private async load(tx: pg.PoolClient, ctx: RequestContext, id: string, lock = false): Promise<Row> {
    const r = (await tx.query<Row>(`SELECT ${COLS} FROM app.security_incidents WHERE tenant_id=$1 AND id=$2 ${lock ? 'FOR UPDATE' : ''}`, [ctx.tenantId, id])).rows[0];
    if (!r) throw notFound();
    return r;
  }
  private async event(tx: pg.PoolClient, ctx: RequestContext, id: string, kind: string, text: string) {
    await tx.query(`INSERT INTO app.security_incident_events (tenant_id, incident_id, kind, text, created_by) VALUES ($1,$2,$3,$4,$5)`, [ctx.tenantId, id, kind, text.slice(0, 2000), ctx.userId]);
  }
  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, id: string, diff?: Record<string, unknown>) {
    // Nunca vai texto livre do incidente para a auditoria: só estados e identificadores.
    return this.audit.record(tx, ctx, { action, resource: { type: 'security_incident', id }, outcome: 'success', diff: diff ? { after: diff } : undefined });
  }

  async list(ctx: RequestContext): Promise<IncidentView[]> {
    return this.tx(ctx, async (tx) => (await tx.query<Row>(`SELECT ${COLS} FROM app.security_incidents WHERE tenant_id=$1 ORDER BY (status='closed'), aware_at DESC LIMIT 200`, [ctx.tenantId])).rows.map((r) => toView(r)));
  }

  async get(ctx: RequestContext, id: string): Promise<{ incident: IncidentView; events: IncidentEvent[] }> {
    return this.tx(ctx, async (tx) => {
      const incident = toView(await this.load(tx, ctx, id));
      const ev = await tx.query<{ id: string; kind: string; text: string; created_at: Date; name: string | null }>(
        `SELECT e.id, e.kind, e.text, e.created_at, u.display_name AS name FROM app.security_incident_events e LEFT JOIN app.users u ON u.id=e.created_by WHERE e.tenant_id=$1 AND e.incident_id=$2 ORDER BY e.created_at, e.id`,
        [ctx.tenantId, id],
      );
      return { incident, events: ev.rows.map((e) => ({ id: e.id, kind: e.kind, text: e.text, createdAt: e.created_at.toISOString(), actorName: e.name })) };
    });
  }

  async create(ctx: RequestContext, i: import('@s3c/contracts').IncidentInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`incident:${ctx.tenantId}`]);
      const n = (await tx.query<{ n: number }>(`SELECT COALESCE(max(number),0)+1 AS n FROM app.security_incidents WHERE tenant_id=$1`, [ctx.tenantId])).rows[0]!.n;
      const r = await tx.query<{ id: string }>(
        `INSERT INTO app.security_incidents (tenant_id, number, title, description, occurred_at, aware_at, nature, data_categories, subjects, affected_count, cause, consequences, containment, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [ctx.tenantId, n, i.title, i.description, i.occurredAt ?? null, i.awareAt, i.nature, i.dataCategories, i.subjects, i.affectedCount ?? null, i.cause ?? null, i.consequences ?? null, i.containment, ctx.userId],
      );
      const id = r.rows[0]!.id;
      await this.event(tx, ctx, id, 'created', `Incidente nº ${n} registrado`);
      await this.log(tx, ctx, 'incident.create', id, { number: n });
      return { id };
    });
  }

  async assess(ctx: RequestContext, id: string, a: { riskLevel: string; relevantRisk: boolean; justification: string; dpoName?: string | null; dpoContact?: string | null }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await this.load(tx, ctx, id, true);
      if (cur.status !== 'open' && cur.status !== 'assessed') throw conflict('Depois de comunicado ou encerrado, a avaliação não muda');
      const deadline = a.relevantRisk ? incidentDeadline(cur.aware_at.toISOString()) : null;
      await tx.query(
        `UPDATE app.security_incidents SET status='assessed', risk_level=$3, relevant_risk=$4, justification=$5, dpo_name=$6, dpo_contact=$7, deadline_at=$8, updated_at=now() WHERE tenant_id=$1 AND id=$2`,
        [ctx.tenantId, id, a.riskLevel, a.relevantRisk, a.justification, a.dpoName ?? null, a.dpoContact ?? null, deadline],
      );
      await this.event(tx, ctx, id, 'assessed', `Risco ${RISK_LABELS[a.riskLevel as keyof typeof RISK_LABELS].toLowerCase()}; ${a.relevantRisk ? 'relevante: comunicar ANPD e titulares' : 'não relevante'}. ${a.justification}`);
      await this.log(tx, ctx, 'incident.assess', id, { riskLevel: a.riskLevel, relevantRisk: a.relevantRisk });
    });
  }

  async note(ctx: RequestContext, id: string, text: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await this.load(tx, ctx, id, true);
      if (cur.status === 'closed') throw conflict('O incidente está encerrado');
      await this.event(tx, ctx, id, 'note', text);
      await this.log(tx, ctx, 'incident.note', id);
    });
  }

  async anpdReported(ctx: RequestContext, id: string, r: { protocol: string; reportedAt: string; delayReason?: string | null }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await this.load(tx, ctx, id, true);
      if (cur.status !== 'assessed' || !cur.relevant_risk) throw conflict('A comunicação à ANPD só se registra em incidente avaliado com risco relevante');
      const at = Date.parse(r.reportedAt);
      if (at > Date.now() + 5 * 60_000) throw invalid('A data da comunicação não pode estar no futuro');
      if (at < cur.aware_at.getTime()) throw invalid('A comunicação não pode ser anterior à ciência do incidente');
      const late = !!cur.deadline_at && at > cur.deadline_at.getTime();
      if (late && !r.delayReason) throw invalid('O prazo de 3 dias úteis foi ultrapassado: informe o motivo do atraso');
      await tx.query(`UPDATE app.security_incidents SET status='reported', anpd_protocol=$3, anpd_reported_at=$4, anpd_delay_reason=$5, updated_at=now() WHERE tenant_id=$1 AND id=$2`, [ctx.tenantId, id, r.protocol, r.reportedAt, late ? r.delayReason : null]);
      await this.event(tx, ctx, id, 'anpd_reported', `Comunicado à ANPD, protocolo ${r.protocol}${late ? ' (fora do prazo)' : ''}`);
      await this.log(tx, ctx, 'incident.anpd_report', id, { late });
    });
  }

  async subjectsNotified(ctx: RequestContext, id: string, n: { notifiedAt: string; via: string }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await this.load(tx, ctx, id, true);
      if (!cur.relevant_risk || (cur.status !== 'assessed' && cur.status !== 'reported')) throw conflict('O aviso aos titulares se registra em incidente avaliado com risco relevante');
      const at = Date.parse(n.notifiedAt);
      if (at > Date.now() + 5 * 60_000) throw invalid('A data do aviso não pode estar no futuro');
      if (at < cur.aware_at.getTime()) throw invalid('O aviso não pode ser anterior à ciência do incidente');
      await tx.query(`UPDATE app.security_incidents SET subjects_notified_at=$3, subjects_notified_via=$4, updated_at=now() WHERE tenant_id=$1 AND id=$2`, [ctx.tenantId, id, n.notifiedAt, n.via]);
      await this.event(tx, ctx, id, 'subjects_notified', `Titulares avisados: ${n.via}`);
      await this.log(tx, ctx, 'incident.subjects_notified', id);
    });
  }

  async close(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await this.load(tx, ctx, id, true);
      const blockers = incidentCloseBlockers({ status: cur.status, relevantRisk: cur.relevant_risk, anpdReportedAt: iso(cur.anpd_reported_at), subjectsNotifiedAt: iso(cur.subjects_notified_at) });
      if (blockers.length) throw conflict(blockers.join('. '));
      await tx.query(`UPDATE app.security_incidents SET status='closed', closed_at=now(), closure_reason=$3, updated_at=now() WHERE tenant_id=$1 AND id=$2`, [ctx.tenantId, id, reason]);
      await this.event(tx, ctx, id, 'closed', reason);
      await this.log(tx, ctx, 'incident.close', id);
    });
  }

  async report(ctx: RequestContext, id: string): Promise<{ text: string }> {
    return this.tx(ctx, async (tx) => {
      const incident = toView(await this.load(tx, ctx, id));
      const t = (await tx.query<{ legal_name: string; cnpj: string }>(`SELECT legal_name, cnpj FROM app.tenants WHERE id=$1`, [ctx.tenantId])).rows[0]!;
      await this.log(tx, ctx, 'incident.report_export', id);
      return { text: renderAnpdReport(incident, { legalName: t.legal_name, cnpj: t.cnpj }) };
    });
  }

  /** Visão do superadmin: só o que ainda exige ação (prazo vencido, não avaliado, relevante sem comunicação). */
  async platformOverview() {
    return this.db.withPlatform(async (tx) => {
      const r = await tx.query<Row & { tenant_id: string; legal_name: string }>(
        `SELECT i.tenant_id, t.legal_name, ${COLS.split(',').map((c) => 'i.' + c.trim()).join(', ')} FROM app.security_incidents i JOIN app.tenants t ON t.id=i.tenant_id
          WHERE i.status <> 'closed' ORDER BY (i.deadline_at IS NULL), i.deadline_at, i.aware_at LIMIT 200`,
      );
      return r.rows.map((x) => ({ tenantId: x.tenant_id, tenantName: x.legal_name, ...toView(x) }));
    });
  }
}
