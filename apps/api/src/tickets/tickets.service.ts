import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DAILY_TICKET_LIMIT,
  DEFENSE_BUSINESS_DAYS,
  FINISHED_STATUSES,
  RECURRENCE_MONTHS,
  addBusinessDays,
  can,
  canReopen,
  canSupervise,
  eventLabel,
  isOwnUnit,
  projectRespondent,
  slaDueAt,
  slaState,
  type MessageAudience,
  type SanctionInput,
  type SanctionView,
  type TicketDetailResponse,
  type TicketInput,
  type TicketKpis,
  type TicketListItem,
  type TicketManageListItem,
  type TicketManagementView,
  type TicketMessageView,
  type TicketPriority,
  type TicketReporterView,
  type TicketRespondentView,
  type TicketStatus,
  type TicketType,
  type UnitOption,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Chamado não encontrado' });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const forbidden = (message: string) => new ForbiddenException({ code: 'FORBIDDEN', message });
const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const UNIT_LABEL = (alias: string) => `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE concat_ws(' › ', nullif(app.structure_path(${alias}.structure_id), ''), ${alias}.code) END`;

interface TicketRow {
  id: string;
  protocol: string;
  type: TicketType;
  category: string;
  title: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  reporter_user_id: string;
  reporter_unit_id: string | null;
  respondent_unit_id: string | null;
  anonymous: boolean;
  occurred_at: Date | null;
  assigned_to: string | null;
  sla_due_at: Date;
  first_response_at: Date | null;
  resolved_at: Date | null;
  dismissal_reason: string | null;
  rating: number | null;
  reopen_count: number;
  created_at: Date;
}

interface SanctionRow {
  id: string;
  level: SanctionView['level'];
  rule_article: string;
  summary: string;
  fine_cents: string | null;
  defense_deadline: string;
  defense_text: string | null;
  defense_at: Date | null;
  decision: 'upheld' | 'revoked' | null;
  decision_note: string | null;
  decided_at: Date | null;
  billing_status: string | null;
  created_at: Date;
  ticket_id: string;
}

const SANCTION_SELECT = `SELECT id, ticket_id, level, rule_article, summary, fine_cents, defense_deadline::text AS defense_deadline, defense_text, defense_at,
  decision, decision_note, decided_at, billing_status, created_at FROM app.ticket_sanctions`;
/** O autor nunca fica sabendo que existe uma sanção: "aguardando a unidade" aparece como "em andamento". */
const reporterStatus = (s: TicketStatus): TicketStatus => (s === 'waiting_respondent' ? 'in_progress' : s);

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Chamados (M04). Cada papel recebe a sua projeção: o autor vê o que escreveu e o desfecho; o reclamado vê só a
 * sanção e o resumo aprovado (projectRespondent); a gestão vê tudo. reporter_user_id nunca sai para o reclamado.
 * Reclamação contra unidade só é lida e tratada por quem supervisiona (síndico e gestão), não pela portaria.
 */
@Injectable()
export class TicketsService {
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

  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, id: string, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, ctx, { action, resource: { type: 'ticket', id }, outcome: 'success', diff });
  }

  private async event(tx: pg.PoolClient, ctx: RequestContext, ticketId: string, kind: string, o: { from?: string; to?: string; note?: string; visible?: boolean } = {}) {
    await tx.query(
      `INSERT INTO app.ticket_events (tenant_id, ticket_id, kind, from_status, to_status, actor_user_id, note, visible_to_reporter) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ctx.tenantId, ticketId, kind, o.from ?? null, o.to ?? null, ctx.userId, o.note ?? null, o.visible ?? false],
    );
  }

  private async load(tx: pg.PoolClient, id: string, lock = false): Promise<TicketRow> {
    const { rows } = await tx.query<TicketRow>(`SELECT * FROM app.tickets WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  /** Gestão que pode tratar este chamado; reclamação contra unidade só com supervisão. */
  private assertManages(ctx: RequestContext, t: TicketRow) {
    if (!can(ctx.roles, 'ticket.manage')) throw forbidden('Só a administração trata chamados');
    if (t.type === 'complaint_neighbor' && !canSupervise(ctx.roles)) throw notFound();
  }

  private toItem(r: TicketRow): TicketListItem {
    return {
      id: r.id,
      protocol: Number(r.protocol),
      type: r.type,
      category: r.category,
      title: r.title,
      status: r.status,
      priority: r.priority,
      createdAt: r.created_at.toISOString(),
      slaDueAt: r.sla_due_at.toISOString(),
      slaState: slaState({ status: r.status, slaDueAt: r.sla_due_at, createdAt: r.created_at, priority: r.priority }),
    };
  }

  // ---------- Abrir e listar ----------

  /** Busca de unidade para reclamar: devolve só o rótulo (nunca moradores) e nunca as unidades do próprio usuário. */
  async searchUnits(ctx: RequestContext, q: string): Promise<UnitOption[]> {
    const term = q.trim();
    if (term.length < 1) return [];
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; label: string }>(
        `SELECT u.id, ${UNIT_LABEL('u')} AS label FROM app.units u
          WHERE u.ended_at IS NULL AND NOT (u.id = ANY($2::uuid[]))
            AND (u.code ILIKE '%' || $1 || '%' OR app.structure_path(u.structure_id) ILIKE '%' || $1 || '%')
          ORDER BY label LIMIT 10`,
        [term.slice(0, 40), ctx.unitIds],
      );
      return rows;
    });
  }


  async create(ctx: RequestContext, input: TicketInput): Promise<{ id: string; protocol: number }> {
    return this.tx(ctx, async (tx) => {
      const n = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.tickets WHERE reporter_user_id = $1 AND created_at > now() - interval '24 hours'`, [ctx.userId]);
      if (n.rows[0]!.n >= DAILY_TICKET_LIMIT) throw new HttpException({ code: 'RATE_LIMITED', message: `Limite de ${DAILY_TICKET_LIMIT} chamados por dia. Tente amanhã.` }, 429);
      if (input.type === 'complaint_neighbor') {
        if (ctx.unitIds.length === 0) throw invalid('Só quem mora ou é dono de uma unidade pode reclamar de outra unidade');
        if (isOwnUnit(input.respondentUnitId!, ctx.unitIds)) throw invalid('Você não pode reclamar da sua própria unidade');
        const u = await tx.query(`SELECT 1 FROM app.units WHERE id = $1 AND ended_at IS NULL`, [input.respondentUnitId]);
        if (!u.rowCount) throw invalid('Unidade reclamada não encontrada neste condomínio');
      }
      const due = slaDueAt(new Date(), 'medium');
      const { rows } = await tx.query<{ id: string; protocol: string }>(
        `INSERT INTO app.tickets (tenant_id, type, category, title, description, reporter_user_id, reporter_unit_id, respondent_unit_id, anonymous, occurred_at, sla_due_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, protocol`,
        [ctx.tenantId, input.type, input.category, input.title, input.description, ctx.userId, ctx.unitIds[0] ?? null, input.respondentUnitId ?? null, input.anonymous, input.occurredAt ?? null, due],
      );
      const t = rows[0]!;
      await this.event(tx, ctx, t.id, 'created', { to: 'open', visible: true });
      await this.log(tx, ctx, 'ticket.create', t.id, { after: { type: input.type, category: input.category } });
      return { id: t.id, protocol: Number(t.protocol) };
    });
  }

  async mine(ctx: RequestContext): Promise<TicketListItem[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<TicketRow>(`SELECT * FROM app.tickets WHERE reporter_user_id = $1 ORDER BY created_at DESC LIMIT 100`, [ctx.userId]);
      return rows.map((r) => ({ ...this.toItem(r), status: reporterStatus(r.status) }));
    });
  }

  async manageList(ctx: RequestContext, f: { status?: string; type?: string; sla?: string }): Promise<TicketManageListItem[]> {
    const supervisor = canSupervise(ctx.roles);
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<TicketRow & { respondent_label: string | null; assigned_name: string | null }>(
        `SELECT t.*, ${UNIT_LABEL('ru')} AS respondent_label, au.display_name AS assigned_name
           FROM app.tickets t LEFT JOIN app.units ru ON ru.id = t.respondent_unit_id LEFT JOIN app.users au ON au.id = t.assigned_to
          WHERE ($1::boolean OR t.type <> 'complaint_neighbor')
            AND ($2::text IS NULL OR t.status = $2) AND ($3::text IS NULL OR t.type = $3)
          ORDER BY (t.status IN ('resolved','closed','dismissed')), t.sla_due_at LIMIT 300`,
        [supervisor, f.status ?? null, f.type ?? null],
      );
      let out = rows.map((r) => ({ ...this.toItem(r), respondentUnitLabel: r.respondent_label, assignedName: r.assigned_name }));
      if (f.sla) out = out.filter((i) => i.slaState === f.sla);
      return out;
    });
  }

  async kpis(ctx: RequestContext): Promise<TicketKpis> {
    const supervisor = canSupervise(ctx.roles);
    return this.tx(ctx, async (tx) => {
      const open = await tx.query<TicketRow>(`SELECT * FROM app.tickets WHERE status NOT IN ('resolved','closed','dismissed') AND ($1::boolean OR type <> 'complaint_neighbor')`, [supervisor]);
      const states = open.rows.map((r) => slaState({ status: r.status, slaDueAt: r.sla_due_at, createdAt: r.created_at, priority: r.priority }));
      const done = await tx.query<{ n: number; hours: number | null; sat: number | null }>(
        `SELECT count(*)::int AS n, avg(extract(epoch FROM resolved_at - created_at) / 3600)::float AS hours, avg(rating)::float AS sat
           FROM app.tickets WHERE resolved_at > now() - interval '30 days' AND ($1::boolean OR type <> 'complaint_neighbor')`,
        [supervisor],
      );
      const byType = await tx.query<{ type: TicketType; n: number }>(
        `SELECT type, count(*)::int AS n FROM app.tickets WHERE created_at > now() - interval '30 days' AND ($1::boolean OR type <> 'complaint_neighbor') GROUP BY type ORDER BY n DESC`,
        [supervisor],
      );
      const d = done.rows[0]!;
      return {
        open: open.rowCount ?? 0,
        overdue: states.filter((s) => s === 'overdue').length,
        dueSoon: states.filter((s) => s === 'due_soon').length,
        resolved30d: d.n,
        avgResolutionHours: d.hours === null ? null : Math.round(d.hours * 10) / 10,
        satisfactionAvg: d.sat === null ? null : Math.round(d.sat * 10) / 10,
        byType: byType.rows.map((r) => ({ type: r.type, count: r.n })),
      };
    });
  }

  // ---------- Detalhe (projeção pelo papel) ----------

  async detail(ctx: RequestContext, id: string): Promise<TicketDetailResponse> {
    return this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id);
      const manages = can(ctx.roles, 'ticket.manage') && (t.type !== 'complaint_neighbor' || canSupervise(ctx.roles));
      if (manages) return { role: 'management', view: await this.managementView(tx, ctx, t) };
      if (t.reporter_user_id === ctx.userId) return { role: 'reporter', view: await this.reporterView(tx, ctx, t) };
      const r = await this.respondentView(tx, ctx, t);
      if (r) return { role: 'respondent', view: r };
      throw notFound();
    });
  }

  private async messages(tx: pg.PoolClient, ctx: RequestContext, ticketId: string, audiences: MessageAudience[]) {
    const { rows } = await tx.query<{ id: string; author_user_id: string; author_side: TicketMessageView['side']; audience: MessageAudience; body: string; created_at: Date }>(
      `SELECT id, author_user_id, author_side, audience, body, created_at FROM app.ticket_messages WHERE ticket_id = $1 AND audience = ANY($2::text[]) ORDER BY created_at`,
      [ticketId, audiences],
    );
    return rows.map((m) => ({ id: m.id, side: m.author_side, body: m.body, at: m.created_at.toISOString(), mine: m.author_user_id === ctx.userId, audience: m.audience }));
  }

  private async reporterView(tx: pg.PoolClient, ctx: RequestContext, t: TicketRow, forManagement = false): Promise<TicketReporterView> {
    const ru = t.respondent_unit_id ? (await tx.query<{ l: string }>(`SELECT ${UNIT_LABEL('u')} AS l FROM app.units u WHERE u.id = $1`, [t.respondent_unit_id])).rows[0]?.l ?? null : null;
    const ev = await tx.query<{ kind: string; to_status: string | null; created_at: Date }>(
      `SELECT kind, to_status, created_at FROM app.ticket_events WHERE ticket_id = $1 ${forManagement ? '' : 'AND visible_to_reporter'} ORDER BY created_at`,
      [t.id],
    );
    const sanctionDecided = t.type === 'complaint_neighbor' && (await tx.query(`SELECT 1 FROM app.ticket_sanctions WHERE ticket_id = $1 AND decision IS NOT NULL`, [t.id])).rowCount! > 0;
    const finished = t.status === 'resolved' || t.status === 'closed';
    const mine = t.reporter_user_id === ctx.userId;
    const item = this.toItem(t);
    return {
      ...item,
      status: forManagement ? item.status : reporterStatus(item.status),
      description: t.description,
      respondentUnitLabel: ru,
      occurredAt: iso(t.occurred_at),
      anonymous: t.anonymous,
      messages: (await this.messages(tx, ctx, t.id, ['reporter'])).map(({ audience: _a, ...m }) => m),
      events: ev.rows.map((e) => ({ kind: e.kind, label: eventLabel(e.kind, forManagement ? e.to_status : e.to_status === 'waiting_respondent' ? 'in_progress' : e.to_status), at: e.created_at.toISOString() })),
      outcome: t.status === 'dismissed' ? 'dismissed' : finished || sanctionDecided ? 'handled_by_management' : null,
      dismissalReason: t.dismissal_reason,
      rating: t.rating,
      canRate: mine && finished && t.rating === null,
      canReopen: mine && finished && canReopen(t.resolved_at),
    };
  }

  private sanctionView(r: SanctionRow): SanctionView {
    return {
      id: r.id,
      level: r.level,
      ruleArticle: r.rule_article,
      summary: r.summary,
      fineCents: r.fine_cents === null ? null : Number(r.fine_cents),
      defenseDeadline: r.defense_deadline,
      defenseText: r.defense_text,
      defenseAt: iso(r.defense_at),
      decision: r.decision,
      decisionNote: r.decision_note,
      decidedAt: iso(r.decided_at),
      billingPending: r.billing_status === 'pending_billing',
      createdAt: r.created_at.toISOString(),
    };
  }

  private async managementView(tx: pg.PoolClient, ctx: RequestContext, t: TicketRow): Promise<TicketManagementView> {
    const base = await this.reporterView(tx, ctx, t, true);
    const who = await tx.query<{ name: string | null; unit: string | null; assigned: string | null }>(
      `SELECT (SELECT display_name FROM app.users WHERE id = $1) AS name,
              (SELECT ${UNIT_LABEL('u')} FROM app.units u WHERE u.id = $2) AS unit,
              (SELECT display_name FROM app.users WHERE id = $3) AS assigned`,
      [t.reporter_user_id, t.reporter_unit_id, t.assigned_to],
    );
    const all = await this.messages(tx, ctx, t.id, ['reporter', 'respondent', 'internal']);
    const sanctions = await tx.query<SanctionRow>(`${SANCTION_SELECT} WHERE ticket_id = $1 ORDER BY created_at`, [t.id]);
    let recurrence = 0;
    let related: { id: string; protocol: number }[] = [];
    if (t.respondent_unit_id) {
      const rel = await tx.query<{ id: string; protocol: string; status: TicketStatus }>(
        `SELECT id, protocol, status FROM app.tickets
          WHERE respondent_unit_id = $1 AND category = $2 AND id <> $3 AND status <> 'dismissed' AND created_at > now() - make_interval(months => $4)`,
        [t.respondent_unit_id, t.category, t.id, RECURRENCE_MONTHS],
      );
      recurrence = rel.rowCount ?? 0;
      related = rel.rows.filter((r) => !FINISHED_STATUSES.includes(r.status)).map((r) => ({ id: r.id, protocol: Number(r.protocol) }));
    }
    const h = who.rows[0]!;
    return {
      ...base,
      // Sugestão anônima: nem a gestão vê quem escreveu.
      reporterName: t.anonymous ? null : h.name,
      reporterUnitLabel: t.anonymous ? null : h.unit,
      respondentUnitId: t.respondent_unit_id,
      assignedTo: t.assigned_to,
      assignedName: h.assigned,
      allMessages: all,
      messages: all.filter((m) => m.audience === 'reporter').map(({ audience: _a, ...m }) => m),
      sanctions: sanctions.rows.map((s) => this.sanctionView(s)),
      recurrence12m: recurrence,
      related,
    };
  }

  /** Visão do reclamado: última sanção emitida para a unidade dele. Sem sanção, o chamado não existe para ele. */
  private async respondentView(tx: pg.PoolClient, ctx: RequestContext, t: TicketRow): Promise<TicketRespondentView | null> {
    if (t.type !== 'complaint_neighbor' || !t.respondent_unit_id || !ctx.unitIds.includes(t.respondent_unit_id)) return null;
    const s = await tx.query<SanctionRow>(`${SANCTION_SELECT} WHERE ticket_id = $1 ORDER BY created_at DESC LIMIT 1`, [t.id]);
    if (!s.rows[0]) return null;
    const msgs = await this.messages(tx, ctx, t.id, ['respondent']);
    const row = s.rows[0];
    return projectRespondent({
      ticketId: t.id,
      category: t.category,
      occurredAt: t.occurred_at,
      sanction: {
        id: row.id,
        level: row.level,
        ruleArticle: row.rule_article,
        summary: row.summary,
        fineCents: row.fine_cents === null ? null : Number(row.fine_cents),
        defenseDeadline: row.defense_deadline,
        defenseText: row.defense_text,
        defenseAt: row.defense_at,
        decision: row.decision,
        createdAt: row.created_at,
      },
      messages: msgs.map(({ audience: _a, ...m }) => m),
      today: todayBR(),
    });
  }

  async respondentList(ctx: RequestContext): Promise<TicketRespondentView[]> {
    if (ctx.unitIds.length === 0) return [];
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<TicketRow>(
        `SELECT t.* FROM app.tickets t WHERE t.respondent_unit_id = ANY($1::uuid[]) AND EXISTS (SELECT 1 FROM app.ticket_sanctions s WHERE s.ticket_id = t.id) ORDER BY t.created_at DESC LIMIT 50`,
        [ctx.unitIds],
      );
      const out: TicketRespondentView[] = [];
      for (const t of rows) {
        const v = await this.respondentView(tx, ctx, t);
        if (v) out.push(v);
      }
      return out;
    });
  }

  // ---------- Conversa ----------

  async postMessage(ctx: RequestContext, id: string, body: string, audience?: MessageAudience): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      const manages = can(ctx.roles, 'ticket.manage') && (t.type !== 'complaint_neighbor' || canSupervise(ctx.roles));
      let side: TicketMessageView['side'];
      let aud: MessageAudience;
      if (manages) {
        side = 'management';
        aud = audience ?? 'reporter';
        if (aud === 'respondent') {
          const has = t.type === 'complaint_neighbor' && (await tx.query(`SELECT 1 FROM app.ticket_sanctions WHERE ticket_id = $1`, [id])).rowCount;
          if (!has) throw invalid('A unidade reclamada só recebe mensagens depois de uma sanção');
        }
      } else if (t.reporter_user_id === ctx.userId) {
        side = 'reporter';
        aud = 'reporter';
      } else if (await this.respondentView(tx, ctx, t)) {
        side = 'respondent';
        aud = 'respondent';
      } else throw notFound();
      if (t.status === 'dismissed' || t.status === 'closed') throw conflict('Este chamado está encerrado. Abra um novo, se precisar.');
      await tx.query(`INSERT INTO app.ticket_messages (tenant_id, ticket_id, author_user_id, author_side, audience, body) VALUES ($1,$2,$3,$4,$5,$6)`, [ctx.tenantId, id, ctx.userId, side, aud, body]);
      if (side === 'management' && aud !== 'internal' && !t.first_response_at) await tx.query(`UPDATE app.tickets SET first_response_at = now() WHERE id = $1`, [id]);
      if (side === 'reporter' && t.status === 'waiting_reporter') {
        await tx.query(`UPDATE app.tickets SET status = 'in_progress', updated_at = now() WHERE id = $1`, [id]);
        await this.event(tx, ctx, id, 'status_changed', { from: t.status, to: 'in_progress', visible: true });
      }
      await this.log(tx, ctx, 'ticket.message', id, { after: { side, audience: aud } });
    });
  }

  // ---------- Gestão ----------

  async triage(ctx: RequestContext, id: string, d: { decision: 'accept' | 'dismiss'; priority?: TicketPriority; reason?: string }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      this.assertManages(ctx, t);
      if (t.status !== 'open') throw conflict('Este chamado já passou pela triagem');
      if (d.decision === 'dismiss') {
        await tx.query(`UPDATE app.tickets SET status='dismissed', dismissal_reason=$2, updated_at=now() WHERE id=$1`, [id, d.reason]);
        await tx.query(`INSERT INTO app.ticket_messages (tenant_id, ticket_id, author_user_id, author_side, audience, body) VALUES ($1,$2,$3,'management','reporter',$4)`, [ctx.tenantId, id, ctx.userId, `Chamado arquivado: ${d.reason}`]);
        await this.event(tx, ctx, id, 'dismissed', { from: 'open', to: 'dismissed', visible: true, note: d.reason });
        await this.log(tx, ctx, 'ticket.dismiss', id, { after: { reason: d.reason } });
        return;
      }
      const priority = d.priority ?? t.priority;
      await tx.query(`UPDATE app.tickets SET status='in_progress', priority=$2, sla_due_at=$3, assigned_to = coalesce(assigned_to, $4), updated_at=now() WHERE id=$1`, [id, priority, slaDueAt(t.created_at, priority), ctx.userId]);
      await this.event(tx, ctx, id, 'accepted', { from: 'open', to: 'in_progress', visible: true });
      await this.log(tx, ctx, 'ticket.accept', id, { after: { priority } });
    });
  }

  async assign(ctx: RequestContext, id: string, userId: string | null): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      this.assertManages(ctx, t);
      if (userId) {
        const m = await tx.query<{ roles: string[] }>(`SELECT roles FROM app.memberships WHERE user_id = $1 AND status = 'active'`, [userId]);
        const ok = m.rows[0] && can(m.rows[0].roles as never, 'ticket.manage') && (t.type !== 'complaint_neighbor' || canSupervise(m.rows[0].roles));
        if (!ok) throw invalid('Esta pessoa não pode tratar este chamado');
      }
      await tx.query(`UPDATE app.tickets SET assigned_to=$2, updated_at=now() WHERE id=$1`, [id, userId]);
      await this.event(tx, ctx, id, 'assigned');
      await this.log(tx, ctx, 'ticket.assign', id, { after: { assignedTo: userId } });
    });
  }

  async changeStatus(ctx: RequestContext, id: string, status: TicketStatus, note?: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      this.assertManages(ctx, t);
      if (t.status === 'open') throw conflict('Faça a triagem antes de mudar a situação');
      if (t.status === 'dismissed' || t.status === 'closed') throw conflict('Chamado encerrado não muda de situação');
      if (status === 'closed' && t.status !== 'resolved') throw conflict('Marque como resolvido antes de encerrar');
      if (t.status === status) throw conflict('O chamado já está nessa situação');
      await tx.query(
        `UPDATE app.tickets SET status=$2, resolved_at = CASE WHEN $2 IN ('resolved','closed') THEN coalesce(resolved_at, now()) ELSE resolved_at END,
                closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE closed_at END, updated_at=now() WHERE id=$1`,
        [id, status],
      );
      await this.event(tx, ctx, id, 'status_changed', { from: t.status, to: status, note, visible: true });
      await this.log(tx, ctx, 'ticket.status', id, { before: { status: t.status }, after: { status } });
    });
  }

  // ---------- Autor ----------

  async rate(ctx: RequestContext, id: string, rating: number, comment?: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      if (t.reporter_user_id !== ctx.userId) throw notFound();
      if (t.status !== 'resolved' && t.status !== 'closed') throw conflict('Só dá para avaliar um chamado resolvido');
      if (t.rating !== null) throw conflict('Este chamado já foi avaliado');
      await tx.query(`UPDATE app.tickets SET rating=$2, rating_comment=$3, status='closed', closed_at=coalesce(closed_at, now()), updated_at=now() WHERE id=$1`, [id, rating, comment ?? null]);
      await this.event(tx, ctx, id, 'rated', { visible: true });
      await this.log(tx, ctx, 'ticket.rate', id, { after: { rating } });
    });
  }

  async reopen(ctx: RequestContext, id: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      if (t.reporter_user_id !== ctx.userId) throw notFound();
      if ((t.status !== 'resolved' && t.status !== 'closed') || !canReopen(t.resolved_at)) throw conflict('Só dá para reabrir até 7 dias depois de resolvido');
      await tx.query(
        `UPDATE app.tickets SET status='in_progress', resolved_at=NULL, closed_at=NULL, rating=NULL, rating_comment=NULL, reopen_count=reopen_count+1, sla_due_at=$2, updated_at=now() WHERE id=$1`,
        [id, slaDueAt(new Date(), t.priority)],
      );
      await this.event(tx, ctx, id, 'reopened', { from: t.status, to: 'in_progress', visible: true, note: t.rating ? `Avaliação anterior: ${t.rating}` : undefined });
      await this.log(tx, ctx, 'ticket.reopen', id, { before: { status: t.status } });
    });
  }

  // ---------- Sanções (reclamação contra unidade) ----------

  async issueSanction(ctx: RequestContext, id: string, input: SanctionInput): Promise<{ id: string; defenseDeadline: string }> {
    return this.tx(ctx, async (tx) => {
      const t = await this.load(tx, id, true);
      if (!canSupervise(ctx.roles)) throw forbidden('Só o síndico e a gestão aplicam sanções');
      if (t.type !== 'complaint_neighbor') throw invalid('Só reclamação contra unidade tem sanção');
      if (t.status === 'open') throw conflict('Faça a triagem antes de aplicar uma sanção');
      if (FINISHED_STATUSES.includes(t.status)) throw conflict('Chamado encerrado não recebe sanção');
      const deadline = addBusinessDays(new Date(`${todayBR()}T12:00:00Z`), DEFENSE_BUSINESS_DAYS).toISOString().slice(0, 10);
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.ticket_sanctions (tenant_id, ticket_id, level, rule_article, summary, fine_cents, defense_deadline, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [ctx.tenantId, id, input.level, input.ruleArticle, input.summary, input.fineCents ?? null, deadline, ctx.userId],
      );
      await tx.query(`UPDATE app.tickets SET status='waiting_respondent', updated_at=now() WHERE id=$1`, [id]);
      await this.event(tx, ctx, id, 'sanction_issued', { from: t.status, to: 'waiting_respondent', note: input.level });
      // O autor só fica sabendo que está em tratativa, sem detalhe da sanção.
      await this.event(tx, ctx, id, 'handling', { visible: true });
      await this.log(tx, ctx, 'ticket.sanction.issue', id, { after: { level: input.level, fineCents: input.fineCents ?? null, defenseDeadline: deadline } });
      return { id: rows[0]!.id, defenseDeadline: deadline };
    });
  }

  private async loadSanction(tx: pg.PoolClient, sanctionId: string): Promise<{ s: SanctionRow; t: TicketRow }> {
    const s = await tx.query<SanctionRow>(`${SANCTION_SELECT} WHERE id = $1 FOR UPDATE`, [sanctionId]);
    if (!s.rows[0]) throw notFound();
    return { s: s.rows[0], t: await this.load(tx, s.rows[0].ticket_id) };
  }

  async defend(ctx: RequestContext, sanctionId: string, text: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const { s, t } = await this.loadSanction(tx, sanctionId);
      if (!t.respondent_unit_id || !ctx.unitIds.includes(t.respondent_unit_id)) throw notFound();
      if (s.decision) throw conflict('A sanção já foi decidida');
      if (s.defense_at) throw conflict('A defesa já foi enviada');
      if (todayBR() > s.defense_deadline) throw conflict('O prazo de defesa terminou');
      await tx.query(`UPDATE app.ticket_sanctions SET defense_text=$2, defense_at=now() WHERE id=$1`, [sanctionId, text]);
      if (t.status === 'waiting_respondent') await tx.query(`UPDATE app.tickets SET status='in_progress', updated_at=now() WHERE id=$1`, [t.id]);
      await this.event(tx, ctx, t.id, 'defense_submitted');
      await this.log(tx, ctx, 'ticket.sanction.defense', t.id, { after: { sanctionId } });
    });
  }

  async decide(ctx: RequestContext, sanctionId: string, decision: 'upheld' | 'revoked', note?: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const { s, t } = await this.loadSanction(tx, sanctionId);
      if (!canSupervise(ctx.roles)) throw forbidden('Só o síndico e a gestão decidem sanções');
      if (s.decision) throw conflict('A sanção já foi decidida');
      if (!s.defense_at && todayBR() <= s.defense_deadline) throw conflict('Aguarde a defesa ou o fim do prazo');
      const billing = s.level === 'fine' && decision === 'upheld' ? 'pending_billing' : null;
      await tx.query(`UPDATE app.ticket_sanctions SET decision=$2, decision_note=$3, decided_by=$4, decided_at=now(), billing_status=$5 WHERE id=$1`, [sanctionId, decision, note ?? null, ctx.userId, billing]);
      if (t.status === 'waiting_respondent') await tx.query(`UPDATE app.tickets SET status='in_progress', updated_at=now() WHERE id=$1`, [t.id]);
      await this.event(tx, ctx, t.id, 'sanction_decided', { note: decision });
      await this.log(tx, ctx, 'ticket.sanction.decide', t.id, { after: { sanctionId, decision, billing } });
    });
  }
}
