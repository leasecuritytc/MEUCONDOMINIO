import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MAX_PINNED,
  can,
  checkExpiry,
  checkSchedule,
  excerptOf,
  urgentConfirmed,
  type Audience,
  type AudiencePreview,
  type NoticeCard,
  type NoticeChannel,
  type NoticeDetail,
  type NoticeInput,
  type NoticeManageDetail,
  type NoticeManageItem,
  type NoticePriority,
  type NoticeReport,
  type NoticeStatus,
  type NoticeUpdate,
  type NoticeCategory,
} from '@s3c/contracts';
import type pg from 'pg';
import { ChannelsService } from './channels.service';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Aviso não encontrado' });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });

interface NoticeRow {
  id: string;
  title: string;
  body_markdown: string;
  category: NoticeCategory;
  priority: NoticePriority;
  audience: Audience[];
  channels: NoticeChannel[];
  requires_ack: boolean;
  pinned: boolean;
  status: NoticeStatus;
  scheduled_at: Date | null;
  published_at: Date | null;
  expires_at: Date | null;
  version: number;
  author_id: string | null;
  recipients_count: number | null;
  archive_reason: string | null;
  updated_at: Date;
}

interface Resolved {
  personId: string;
  unitId: string | null;
  hasLogin: boolean;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const MURAL_LIMIT = 100;

/**
 * Quadro de avisos (M03). O mural é o canal desta entrega. Ao publicar, os destinatários são
 * resolvidos e congelados na mesma transação (prova de alcance); abrir e dar ciência atualizam
 * só a linha do destinatário. Aviso publicado não muda de público: edição gera nova versão do texto.
 * Agendamento sem fila: avisos vencidos são publicados na próxima leitura do condomínio (ADR 0012).
 */
@Injectable()
export class NoticesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly channels: ChannelsService,
  ) {}

  private async tx<T>(ctx: RequestContext, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withTenant(ctx, fn);
    } catch (err) {
      mapPgError(err);
    }
  }

  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, id: string, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, ctx, { action, resource: { type: 'notice', id }, outcome: 'success', diff });
  }

  // ---------- Público ----------

  /** Resolve o público no momento da chamada. Pessoas repetidas contam uma vez. */
  private async resolve(tx: pg.PoolClient, audience: Audience[]): Promise<Resolved[]> {
    const out = new Map<string, Resolved>();
    const add = (rows: { person_id: string; unit_id: string | null; has_login: boolean }[]) => {
      for (const r of rows) if (!out.has(r.person_id)) out.set(r.person_id, { personId: r.person_id, unitId: r.unit_id, hasLogin: r.has_login });
    };
    const occupants = (extra: string) =>
      `SELECT o.person_id, o.unit_id, p.user_id IS NOT NULL AS has_login
         FROM app.occupancies o
         JOIN app.units u ON u.id = o.unit_id AND u.ended_at IS NULL
         JOIN app.people p ON p.id = o.person_id AND p.ended_at IS NULL
        WHERE (o.ends_on IS NULL OR o.ends_on >= current_date) AND o.relation <> 'employee' ${extra}
        ORDER BY o.is_financial_responsible DESC, o.created_at`;
    for (const a of audience) {
      switch (a.kind) {
        case 'all':
          add((await tx.query(occupants(''))).rows);
          break;
        case 'structures':
          add(
            (
              await tx.query(
                `WITH RECURSIVE tree AS (
                   SELECT id FROM app.structures WHERE id = ANY($1::uuid[]) AND ended_at IS NULL
                   UNION SELECT c.id FROM app.structures c JOIN tree t ON c.parent_id = t.id WHERE c.ended_at IS NULL)
                 ${occupants('AND u.structure_id IN (SELECT id FROM tree)')}`,
                [a.structureIds],
              )
            ).rows,
          );
          break;
        case 'units':
          add((await tx.query(occupants('AND o.unit_id = ANY($1::uuid[])'), [a.unitIds])).rows);
          break;
        case 'occupancy':
          add((await tx.query(occupants('AND o.relation = ANY($1::text[])'), [a.types])).rows);
          break;
        case 'staff':
          add(
            (
              await tx.query(
                `SELECT s.person_id, s.unit_id, p.user_id IS NOT NULL AS has_login
                   FROM app.staff_assignments s JOIN app.people p ON p.id = s.person_id AND p.ended_at IS NULL
                  WHERE s.status <> 'ended' AND ($1::text[] IS NULL OR s.function = ANY($1))
                    AND ($2::uuid[] IS NULL OR s.service_company_id = ANY($2))`,
                [a.functions?.length ? a.functions : null, a.serviceCompanyIds?.length ? a.serviceCompanyIds : null],
              )
            ).rows,
          );
          break;
        case 'roles':
          add(
            (
              await tx.query(
                `SELECT p.id AS person_id, NULL::uuid AS unit_id, true AS has_login
                   FROM app.memberships m JOIN app.people p ON p.user_id = m.user_id AND p.tenant_id = m.tenant_id AND p.ended_at IS NULL
                  WHERE m.status = 'active' AND m.roles && $1::text[]`,
                [a.roles],
              )
            ).rows,
          );
          break;
      }
    }
    return [...out.values()];
  }

  async preview(ctx: RequestContext, audience: Audience[]): Promise<AudiencePreview> {
    return this.tx(ctx, async (tx) => {
      const r = await this.resolve(tx, audience);
      return { people: r.length, units: new Set(r.map((x) => x.unitId).filter(Boolean)).size, withoutLogin: r.filter((x) => !x.hasLogin).length };
    });
  }

  // ---------- Gestão ----------

  private toManage(r: NoticeRow & { opened?: number; acked?: number }): NoticeManageItem {
    return {
      id: r.id,
      title: r.title,
      category: r.category,
      priority: r.priority,
      status: r.status,
      pinned: r.pinned,
      requiresAck: r.requires_ack,
      scheduledAt: iso(r.scheduled_at),
      publishedAt: iso(r.published_at),
      expiresAt: iso(r.expires_at),
      recipients: r.recipients_count ?? 0,
      opened: Number(r.opened ?? 0),
      acknowledged: Number(r.acked ?? 0),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  async manageList(ctx: RequestContext): Promise<NoticeManageItem[]> {
    await this.publishDue(ctx);
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<NoticeRow & { opened: number; acked: number }>(
        `SELECT n.*, count(r.person_id) FILTER (WHERE r.opened_at IS NOT NULL) AS opened,
                count(r.person_id) FILTER (WHERE r.acknowledged_at IS NOT NULL) AS acked
           FROM app.notices n LEFT JOIN app.notice_recipients r ON r.notice_id = n.id
          GROUP BY n.id ORDER BY (n.status = 'archived'), n.updated_at DESC LIMIT 300`,
      );
      return rows.map((r) => this.toManage(r));
    });
  }

  async manageDetail(ctx: RequestContext, id: string): Promise<NoticeManageDetail> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<NoticeRow & { opened: number; acked: number }>(
        `SELECT n.*, count(r.person_id) FILTER (WHERE r.opened_at IS NOT NULL) AS opened,
                count(r.person_id) FILTER (WHERE r.acknowledged_at IS NOT NULL) AS acked
           FROM app.notices n LEFT JOIN app.notice_recipients r ON r.notice_id = n.id WHERE n.id = $1 GROUP BY n.id`,
        [id],
      );
      const r = rows[0];
      if (!r) throw notFound();
      return { ...this.toManage(r), bodyMarkdown: r.body_markdown, audience: r.audience, channels: r.channels, version: r.version, archiveReason: r.archive_reason };
    });
  }

  async create(ctx: RequestContext, input: NoticeInput): Promise<{ id: string }> {
    const bad = checkExpiry(input.expiresAt ? new Date(input.expiresAt) : null, null);
    if (bad) throw invalid(bad);
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.notices (tenant_id, title, body_markdown, category, priority, audience, channels, requires_ack, pinned, expires_at, author_id)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11) RETURNING id`,
        [ctx.tenantId, input.title, input.bodyMarkdown, input.category, input.priority, JSON.stringify(input.audience), input.channels, input.requiresAck, input.pinned, input.expiresAt ?? null, ctx.userId],
      );
      const id = rows[0]!.id;
      await this.log(tx, ctx, 'notice.create', id, { after: { title: input.title, category: input.category, priority: input.priority } });
      return { id };
    });
  }

  async update(ctx: RequestContext, id: string, patch: NoticeUpdate): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id);
      if (n.status === 'archived') throw conflict('Aviso arquivado não pode ser editado');
      const published = n.status === 'published';
      if (published && (patch.audience !== undefined || patch.channels !== undefined || patch.priority !== undefined || patch.requiresAck !== undefined)) {
        throw conflict('Aviso publicado: só texto, categoria, fixação e expiração podem mudar. Para outro público, publique um novo aviso.');
      }
      const next = {
        title: patch.title ?? n.title,
        body: patch.bodyMarkdown ?? n.body_markdown,
        category: patch.category ?? n.category,
        priority: patch.priority ?? n.priority,
        audience: patch.audience ?? n.audience,
        channels: patch.channels ?? n.channels,
        ack: patch.requiresAck ?? n.requires_ack,
        pinned: patch.pinned ?? n.pinned,
        expires: patch.expiresAt === undefined ? n.expires_at : patch.expiresAt ? new Date(patch.expiresAt) : null,
      };
      const bad = patch.expiresAt !== undefined ? checkExpiry(next.expires, n.published_at ?? n.scheduled_at) : null;
      if (bad) throw invalid(bad);
      if (published && next.pinned && !n.pinned) await this.assertPinRoom(tx, id);
      const textChanged = next.title !== n.title || next.body !== n.body_markdown;
      if (published && textChanged) {
        await tx.query(`INSERT INTO app.notice_versions (tenant_id, notice_id, version, title, body_markdown, edited_by) VALUES ($1,$2,$3,$4,$5,$6)`, [ctx.tenantId, id, n.version, n.title, n.body_markdown, ctx.userId]);
      }
      await tx.query(
        `UPDATE app.notices SET title=$2, body_markdown=$3, category=$4, priority=$5, audience=$6::jsonb, channels=$7, requires_ack=$8, pinned=$9,
                expires_at=$10, version = version + $11, updated_at = now() WHERE id = $1`,
        [id, next.title, next.body, next.category, next.priority, JSON.stringify(next.audience), next.channels, next.ack, next.pinned, next.expires, published && textChanged ? 1 : 0],
      );
      await this.log(tx, ctx, 'notice.update', id, { before: { title: n.title, pinned: n.pinned }, after: { title: next.title, pinned: next.pinned, textChanged } });
    });
  }

  async publish(ctx: RequestContext, id: string, confirmUrgent?: string): Promise<{ recipients: number }> {
    return this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id);
      if (n.status !== 'draft' && n.status !== 'scheduled') throw conflict('Só rascunho ou aviso agendado pode ser publicado');
      if (!urgentConfirmed(n.priority, confirmUrgent)) throw invalid('Aviso urgente: digite URGENTE para confirmar');
      const bad = checkExpiry(n.expires_at, new Date());
      if (bad) throw invalid(bad);
      return { recipients: await this.doPublish(tx, ctx, n) };
    }).then(async (r) => {
      await this.channels.dispatch(ctx, id).catch(() => undefined); // o aviso já está no mural: erro de canal não desfaz a publicação
      return r;
    });
  }

  async schedule(ctx: RequestContext, id: string, scheduledAt: Date): Promise<void> {
    const bad = checkSchedule(scheduledAt);
    if (bad) throw invalid(bad);
    await this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id);
      if (n.status !== 'draft' && n.status !== 'scheduled') throw conflict('Só rascunho pode ser agendado');
      const e = checkExpiry(n.expires_at, scheduledAt);
      if (e) throw invalid(e);
      await tx.query(`UPDATE app.notices SET status='scheduled', scheduled_at=$2, updated_at=now() WHERE id=$1`, [id, scheduledAt]);
      await this.log(tx, ctx, 'notice.schedule', id, { after: { scheduledAt: scheduledAt.toISOString() } });
    });
  }

  async unschedule(ctx: RequestContext, id: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id);
      if (n.status !== 'scheduled') throw conflict('O aviso não está agendado');
      await tx.query(`UPDATE app.notices SET status='draft', scheduled_at=NULL, updated_at=now() WHERE id=$1`, [id]);
      await this.log(tx, ctx, 'notice.unschedule', id);
    });
  }

  async archive(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id);
      if (n.status === 'archived') throw conflict('Aviso já arquivado');
      await tx.query(`UPDATE app.notices SET status='archived', archived_at=now(), archive_reason=$2, pinned=false, updated_at=now() WHERE id=$1`, [id, reason]);
      await this.log(tx, ctx, 'notice.archive', id, { before: { status: n.status }, after: { reason } });
    });
  }

  async report(ctx: RequestContext, id: string): Promise<NoticeReport> {
    return this.tx(ctx, async (tx) => {
      const n = await this.lock(tx, id, false);
      const c = await tx.query<{ total: number; no_login: number; opened: number; acked: number }>(
        `SELECT count(*) AS total, count(*) FILTER (WHERE NOT has_login) AS no_login,
                count(*) FILTER (WHERE opened_at IS NOT NULL) AS opened, count(*) FILTER (WHERE acknowledged_at IS NOT NULL) AS acked
           FROM app.notice_recipients WHERE notice_id = $1`,
        [id],
      );
      const pend = await tx.query<{ person_id: string; full_name: string; unit_label: string | null }>(
        `SELECT p.id AS person_id, p.full_name,
                CASE WHEN u.id IS NULL THEN NULL ELSE concat_ws(' › ', nullif(app.structure_path(u.structure_id), ''), u.code) END AS unit_label
           FROM app.notice_recipients r JOIN app.people p ON p.id = r.person_id LEFT JOIN app.units u ON u.id = r.unit_id
          WHERE r.notice_id = $1 AND ${n.requires_ack ? 'r.acknowledged_at IS NULL' : 'r.opened_at IS NULL'}
          ORDER BY p.full_name LIMIT 500`,
        [id],
      );
      const k = c.rows[0]!;
      return {
        noticeId: id,
        title: n.title,
        status: n.status,
        publishedAt: iso(n.published_at),
        recipients: Number(k.total),
        withoutLogin: Number(k.no_login),
        opened: Number(k.opened),
        acknowledged: Number(k.acked),
        requiresAck: n.requires_ack,
        pending: pend.rows.map((p) => ({ personId: p.person_id, name: p.full_name, unitLabel: p.unit_label })),
      };
    });
  }

  // ---------- Mural ----------

  private async personIds(tx: pg.PoolClient, ctx: RequestContext): Promise<string[]> {
    const { rows } = await tx.query<{ id: string }>(`SELECT id FROM app.people WHERE user_id = $1 AND ended_at IS NULL`, [ctx.userId]);
    return rows.map((r) => r.id);
  }

  private toCard(r: NoticeRow & { is_recipient: boolean; opened_at: Date | null; acked_at: Date | null }): NoticeCard {
    return {
      id: r.id,
      title: r.title,
      excerpt: excerptOf(r.body_markdown),
      category: r.category,
      priority: r.priority,
      pinned: r.pinned,
      requiresAck: r.requires_ack,
      publishedAt: r.published_at!.toISOString(),
      expiresAt: iso(r.expires_at),
      edited: r.version > 1,
      unread: r.is_recipient && !r.opened_at,
      pendingAck: r.is_recipient && r.requires_ack && !r.acked_at,
    };
  }

  async mural(ctx: RequestContext): Promise<NoticeCard[]> {
    await this.publishDue(ctx);
    const manager = can(ctx.roles, 'notice.publish');
    return this.tx(ctx, async (tx) => {
      const people = await this.personIds(tx, ctx);
      const { rows } = await tx.query(
        `SELECT n.*, r.is_recipient, r.opened_at, r.acked_at FROM app.notices n
           LEFT JOIN LATERAL (SELECT count(*) > 0 AS is_recipient, min(opened_at) AS opened_at, min(acknowledged_at) AS acked_at
                                FROM app.notice_recipients WHERE notice_id = n.id AND person_id = ANY($1::uuid[])) r ON true
          WHERE n.status = 'published' AND (n.expires_at IS NULL OR n.expires_at > now()) AND ($2::boolean OR r.is_recipient)
          ORDER BY n.pinned DESC, n.published_at DESC LIMIT ${MURAL_LIMIT}`,
        [people, manager],
      );
      return rows.map((r) => this.toCard(r));
    });
  }

  async detail(ctx: RequestContext, id: string): Promise<NoticeDetail> {
    const manager = can(ctx.roles, 'notice.publish');
    return this.tx(ctx, async (tx) => {
      const people = await this.personIds(tx, ctx);
      const { rows } = await tx.query(
        `SELECT n.*, r.is_recipient, r.opened_at, r.acked_at, (SELECT display_name FROM app.users WHERE id = n.author_id) AS author_name
           FROM app.notices n
           LEFT JOIN LATERAL (SELECT count(*) > 0 AS is_recipient, min(opened_at) AS opened_at, min(acknowledged_at) AS acked_at
                                FROM app.notice_recipients WHERE notice_id = n.id AND person_id = ANY($2::uuid[])) r ON true
          WHERE n.id = $1 AND n.status = 'published' AND (n.expires_at IS NULL OR n.expires_at > now()) AND ($3::boolean OR r.is_recipient)`,
        [id, people, manager],
      );
      const r = rows[0];
      if (!r) throw notFound();
      if (r.is_recipient && !r.opened_at) {
        await tx.query(`UPDATE app.notice_recipients SET opened_at = now() WHERE notice_id = $1 AND person_id = ANY($2::uuid[]) AND opened_at IS NULL`, [id, people]);
        r.opened_at = new Date();
      }
      const v = await tx.query<{ version: number; title: string; body_markdown: string; edited_at: Date }>(
        `SELECT version, title, body_markdown, edited_at FROM app.notice_versions WHERE notice_id = $1 ORDER BY version DESC`,
        [id],
      );
      return {
        ...this.toCard(r),
        bodyMarkdown: r.body_markdown,
        authorName: r.author_name,
        version: r.version,
        acknowledgedAt: iso(r.acked_at),
        versions: v.rows.map((x) => ({ version: x.version, title: x.title, bodyMarkdown: x.body_markdown, editedAt: x.edited_at.toISOString() })),
      };
    });
  }

  async acknowledge(ctx: RequestContext, id: string): Promise<{ acknowledgedAt: string }> {
    return this.tx(ctx, async (tx) => {
      const people = await this.personIds(tx, ctx);
      const n = await tx.query<{ requires_ack: boolean }>(
        `SELECT requires_ack FROM app.notices WHERE id = $1 AND status = 'published' AND (expires_at IS NULL OR expires_at > now())`,
        [id],
      );
      if (!n.rows[0]) throw notFound();
      if (!n.rows[0].requires_ack) throw conflict('Este aviso não pede ciência');
      const r = await tx.query<{ acknowledged_at: Date }>(
        `UPDATE app.notice_recipients SET opened_at = coalesce(opened_at, now()), acknowledged_at = coalesce(acknowledged_at, now())
          WHERE notice_id = $1 AND person_id = ANY($2::uuid[]) RETURNING acknowledged_at`,
        [id, people],
      );
      if (!r.rows[0]) throw notFound();
      await this.log(tx, ctx, 'notice.acknowledge', id);
      return { acknowledgedAt: r.rows[0].acknowledged_at.toISOString() };
    });
  }

  // ---------- Internos ----------

  private async lock(tx: pg.PoolClient, id: string, forUpdate = true): Promise<NoticeRow> {
    const { rows } = await tx.query<NoticeRow>(`SELECT * FROM app.notices WHERE id = $1 ${forUpdate ? 'FOR UPDATE' : ''}`, [id]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  /** No máximo 3 avisos fixados e vivos por condomínio. */
  private async assertPinRoom(tx: pg.PoolClient, exceptId: string) {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('notice-pin:' || app.current_tenant_id()::text))`);
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.notices WHERE pinned AND status = 'published' AND (expires_at IS NULL OR expires_at > now()) AND id <> $1`,
      [exceptId],
    );
    if (rows[0]!.n >= MAX_PINNED) throw conflict(`No máximo ${MAX_PINNED} avisos fixados. Desafixe um antes.`);
  }

  /** Resolve o público, congela os destinatários e marca como publicado (mesma transação). */
  private async doPublish(tx: pg.PoolClient, ctx: RequestContext, n: NoticeRow): Promise<number> {
    if (n.pinned) await this.assertPinRoom(tx, n.id);
    const people = await this.resolve(tx, n.audience);
    if (people.length === 0) throw invalid('O público escolhido não tem nenhuma pessoa cadastrada');
    await tx.query(
      `INSERT INTO app.notice_recipients (tenant_id, notice_id, person_id, unit_id, has_login)
       SELECT $1, $2, x.person_id, x.unit_id, x.has_login
         FROM unnest($3::uuid[], $4::uuid[], $5::boolean[]) AS x(person_id, unit_id, has_login) ON CONFLICT DO NOTHING`,
      [ctx.tenantId, n.id, people.map((p) => p.personId), people.map((p) => p.unitId), people.map((p) => p.hasLogin)],
    );
    await this.channels.enqueue(tx, ctx, n.id, n.priority, n.channels, people.map((p) => p.personId));
    await tx.query(`UPDATE app.notices SET status='published', published_at=now(), recipients_count=$2, updated_at=now() WHERE id=$1`, [n.id, people.length]);
    await this.log(tx, ctx, 'notice.publish', n.id, { before: { status: n.status }, after: { status: 'published', recipients: people.length, priority: n.priority, requiresAck: n.requires_ack } });
    return people.length;
  }

  /** Publica avisos agendados que já venceram; os que expiraram antes são arquivados. */
  private async publishDue(ctx: RequestContext): Promise<void> {
    const due = await this.tx(ctx, (tx) => tx.query<{ id: string }>(`SELECT id FROM app.notices WHERE status = 'scheduled' AND scheduled_at <= now() LIMIT 20`));
    for (const { id } of due.rows) {
      try {
        await this.tx(ctx, async (tx) => {
          const { rows } = await tx.query<NoticeRow>(`SELECT * FROM app.notices WHERE id = $1 AND status = 'scheduled' AND scheduled_at <= now() FOR UPDATE SKIP LOCKED`, [id]);
          const n = rows[0];
          if (!n) return;
          if (n.expires_at && n.expires_at <= new Date()) {
            await tx.query(`UPDATE app.notices SET status='archived', archived_at=now(), archive_reason='Expirou antes da publicação agendada', pinned=false, updated_at=now() WHERE id=$1`, [id]);
            await this.log(tx, ctx, 'notice.archive', id, { after: { reason: 'expired_before_schedule' } });
            return;
          }
          await this.doPublish(tx, ctx, n);
        });
        await this.channels.dispatch(ctx, id).catch(() => undefined);
      } catch {
        // Um aviso com problema (ex.: público vazio) volta a rascunho para a gestão corrigir.
        await this.tx(ctx, async (tx) => {
          await tx.query(`UPDATE app.notices SET status='draft', scheduled_at=NULL, updated_at=now() WHERE id=$1 AND status='scheduled'`, [id]);
          await this.log(tx, ctx, 'notice.schedule_failed', id);
        });
      }
    }
  }
}
