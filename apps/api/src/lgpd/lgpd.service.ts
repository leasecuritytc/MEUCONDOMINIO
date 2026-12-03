import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { anonymizationBlockers, LGPD_SLA_DAYS, type LgpdRequestView } from '@s3c/contracts';
import { verifyChainText } from '@s3c/contracts/audit';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';

import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const notFound = (message: string) => new NotFoundException({ code: 'NOT_FOUND', message });
const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

interface ReqRow {
  id: string; kind: LgpdRequestView['kind']; status: LgpdRequestView['status']; description: string; opened_at: Date; due_on: string; requester_name: string; resolution: string | null; resolved_at: Date | null; anonymized: boolean;
}
const REQ_SELECT = `SELECT r.id, r.kind, r.status, r.description, r.opened_at, r.due_on::text, p.full_name AS requester_name, r.resolution, r.resolved_at, r.anonymized
  FROM app.data_subject_requests r JOIN app.people p ON p.tenant_id = r.tenant_id AND p.id = r.person_id`;
const toView = (r: ReqRow, today = todayBR()): LgpdRequestView => ({
  id: r.id, kind: r.kind, status: r.status, description: r.description, openedAt: r.opened_at.toISOString(), dueOn: r.due_on,
  overdue: (r.status === 'open' || r.status === 'in_review') && r.due_on < today, requesterName: r.requester_name, resolution: r.resolution, resolvedAt: r.resolved_at?.toISOString() ?? null, anonymized: r.anonymized,
});

@Injectable()
export class LgpdService {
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

  private async myPerson(tx: pg.PoolClient, ctx: RequestContext): Promise<{ id: string }> {
    const p = (await tx.query<{ id: string }>(`SELECT id FROM app.people WHERE tenant_id=$1 AND user_id=$2 AND anonymized_at IS NULL ORDER BY ended_at NULLS FIRST LIMIT 1`, [ctx.tenantId, ctx.userId])).rows[0];
    if (!p) throw conflict('Não encontramos seu cadastro neste condomínio. Fale com a administração.');
    return p;
  }

  // ---------- Titular ----------

  async open(ctx: RequestContext, input: { kind: string; description: string }): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const person = await this.myPerson(tx, ctx);
      const r = await tx.query<{ id: string }>(
        `INSERT INTO app.data_subject_requests (tenant_id, person_id, requester_user_id, kind, description, due_on) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT DO NOTHING RETURNING id`,
        [ctx.tenantId, person.id, ctx.userId, input.kind, input.description, addDays(todayBR(), LGPD_SLA_DAYS)],
      );
      if (!r.rows[0]) throw conflict('Você já tem um pedido deste tipo em andamento');
      await this.log(tx, ctx, 'lgpd.request.open', 'data_subject_request', r.rows[0].id, { after: { kind: input.kind } });
      return r.rows[0];
    });
  }

  async mine(ctx: RequestContext): Promise<LgpdRequestView[]> {
    return this.tx(ctx, async (tx) => (await tx.query<ReqRow>(`${REQ_SELECT} WHERE r.requester_user_id=$1 ORDER BY r.opened_at DESC LIMIT 50`, [ctx.userId])).rows.map((r) => toView(r)));
  }

  /** Cópia dos dados do próprio titular (acesso e portabilidade). CPF só mascarado. */
  async exportMine(ctx: RequestContext) {
    return this.tx(ctx, async (tx) => {
      const person = await this.myPerson(tx, ctx);
      const p = (await tx.query(`SELECT full_name, cpf_masked, email, phone, birth_date::text, created_at FROM app.people WHERE tenant_id=$1 AND id=$2`, [ctx.tenantId, person.id])).rows[0];
      const occ = (await tx.query(`SELECT u.code AS unit, o.relation, o.is_financial_responsible, o.starts_on::text, o.ends_on::text, o.end_reason FROM app.occupancies o JOIN app.units u ON u.tenant_id=o.tenant_id AND u.id=o.unit_id WHERE o.tenant_id=$1 AND o.person_id=$2 ORDER BY o.starts_on`, [ctx.tenantId, person.id])).rows;
      const veh = (await tx.query(`SELECT kind, plate, brand, model FROM app.vehicles WHERE tenant_id=$1 AND person_id=$2`, [ctx.tenantId, person.id])).rows;
      const ch = (await tx.query(`SELECT kind, description, amount_cents::text, due_date::text, status FROM app.charges WHERE tenant_id=$1 AND payer_person_id=$2 ORDER BY due_date DESC LIMIT 500`, [ctx.tenantId, person.id])).rows;
      await this.log(tx, ctx, 'lgpd.export', 'person', person.id);
      return { generatedAt: new Date().toISOString(), person: { ...p, createdAt: p.created_at.toISOString(), created_at: undefined }, occupancies: occ, vehicles: veh, charges: ch.map((c) => ({ ...c, amountCents: Number(c.amount_cents), amount_cents: undefined })) };
    });
  }

  // ---------- Administração ----------

  async list(ctx: RequestContext, status?: string): Promise<LgpdRequestView[]> {
    return this.tx(ctx, async (tx) => {
      const where = status === 'open' ? `WHERE r.status IN ('open','in_review')` : '';
      return (await tx.query<ReqRow>(`${REQ_SELECT} ${where} ORDER BY r.due_on, r.opened_at LIMIT 200`)).rows.map((r) => toView(r));
    });
  }

  async start(ctx: RequestContext, id: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.data_subject_requests SET status='in_review', handled_by=$2 WHERE id=$1 AND status='open' RETURNING id`, [id, ctx.userId]);
      if (!r.rowCount) throw conflict('O pedido não está aberto');
      await this.log(tx, ctx, 'lgpd.request.start', 'data_subject_request', id);
    });
  }

  async resolve(ctx: RequestContext, id: string, input: { outcome: 'fulfilled' | 'rejected'; resolution: string; anonymize: boolean }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = (await tx.query<{ id: string; person_id: string; kind: string; status: string }>(`SELECT id, person_id, kind, status FROM app.data_subject_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!r) throw notFound('Pedido não encontrado');
      if (r.status === 'fulfilled' || r.status === 'rejected') throw conflict('O pedido já foi respondido');
      if (input.anonymize && r.kind !== 'anonymization') throw invalid('Só pedido de anonimização pode anonimizar');
      if (input.anonymize) {
        const info = (await tx.query<{ occ: string; open: string; anon: boolean }>(
          `SELECT (SELECT count(*) FROM app.occupancies WHERE tenant_id=$1 AND person_id=$2 AND ends_on IS NULL)::text AS occ,
                  (SELECT count(*) FROM app.charges WHERE tenant_id=$1 AND payer_person_id=$2 AND status IN ('pending','overdue'))::text AS open,
                  (SELECT anonymized_at IS NOT NULL FROM app.people WHERE tenant_id=$1 AND id=$2) AS anon`,
          [ctx.tenantId, r.person_id],
        )).rows[0]!;
        const blockers = anonymizationBlockers({ activeOccupancies: Number(info.occ), openCharges: Number(info.open), alreadyAnonymized: info.anon });
        if (blockers.length) throw conflict(blockers.join('. '));
        await tx.query(
          `UPDATE app.people SET full_name='Titular anonimizado', cpf_enc=NULL, cpf_hash=NULL, cpf_masked=NULL, email=NULL, phone=NULL, birth_date=NULL, notes=NULL, user_id=NULL,
                  anonymized_at=now(), ended_at=coalesce(ended_at, now()), end_reason=coalesce(end_reason, 'Anonimizado a pedido do titular (LGPD)') WHERE tenant_id=$1 AND id=$2`,
          [ctx.tenantId, r.person_id],
        );
        await this.log(tx, ctx, 'lgpd.person.anonymize', 'person', r.person_id, { after: { requestId: id } });
      }
      await tx.query(`UPDATE app.data_subject_requests SET status=$2, resolution=$3, resolved_at=now(), handled_by=$4, anonymized=$5 WHERE id=$1`, [id, input.outcome, input.resolution, ctx.userId, input.anonymize]);
      await this.log(tx, ctx, 'lgpd.request.resolve', 'data_subject_request', id, { after: { outcome: input.outcome, anonymized: input.anonymize } });
    });
  }

  // ---------- Auditoria (superadmin) ----------

  async auditList(a: ActorLike, f: AuditFilter) {
    return this.db.withPlatform(async (tx) => {
      const { sql, params } = this.auditWhere(f);
      params.push(Math.min(f.limit ?? 100, 500));
      const { rows } = await tx.query(`SELECT id, chain, seq, occurred_at, tenant_id, payload FROM audit.audit_log ${sql} ORDER BY id DESC LIMIT $${params.length}`, params);
      return rows.map((r) => ({ id: String(r.id), chain: r.chain, seq: Number(r.seq), occurredAt: r.occurred_at.toISOString(), tenantId: r.tenant_id, action: r.payload.action, resourceType: r.payload.resource?.type ?? null, resourceId: r.payload.resource?.id ?? null, outcome: r.payload.outcome, actorUserId: r.payload.actor?.userId ?? null, actorRoles: r.payload.actor?.roles ?? [], ip: r.payload.context?.ip ?? null }));
    });
  }

  async auditDetail(id: string) {
    return this.db.withPlatform(async (tx) => {
      const r = (await tx.query(`SELECT id, chain, seq, occurred_at, tenant_id, payload, prev_hash, hash FROM audit.audit_log WHERE id=$1`, [id])).rows[0];
      if (!r) throw notFound('Registro não encontrado');
      return { id: String(r.id), chain: r.chain, seq: Number(r.seq), occurredAt: r.occurred_at.toISOString(), tenantId: r.tenant_id, payload: r.payload, prevHash: r.prev_hash, hash: r.hash };
    });
  }

  private auditWhere(f: AuditFilter) {
    const w: string[] = [];
    const params: unknown[] = [];
    const add = (cond: string, v: unknown) => { params.push(v); w.push(cond.replace('?', `$${params.length}`)); };
    if (f.tenantId) add('tenant_id = ?', f.tenantId);
    if (f.action) add(`payload->>'action' LIKE ?`, `${f.action.replace(/[%_\\]/g, '')}%`);
    if (f.actor) add(`payload->'actor'->>'userId' = ?`, f.actor);
    if (f.outcome) add(`payload->>'outcome' = ?`, f.outcome);
    if (f.from) add('occurred_at >= ?::date', f.from);
    if (f.to) add(`occurred_at < (?::date + 1)`, f.to);
    return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', params };
  }

  /** Reverifica a cadeia de hash de uma ou de todas as cadeias. Só leitura; o resultado também é auditado. */
  async auditVerify(a: ActorLike, chain?: string) {
    return this.db.withPlatform(async (tx) => {
      const chains = chain ? [chain] : (await tx.query<{ chain: string }>(`SELECT DISTINCT chain FROM audit.audit_log ORDER BY chain`)).rows.map((r) => r.chain);
      const out: { chain: string; count: number; ok: boolean; brokenAt: number | null; reason: string | null }[] = [];
      for (const c of chains) {
        const { rows } = await tx.query<{ seq: string; payload_text: string; prev_hash: string; hash: string }>(`SELECT seq, payload_text, prev_hash, hash FROM audit.audit_log WHERE chain=$1 ORDER BY seq`, [c]);
        const v = verifyChainText(rows.map((r) => ({ seq: Number(r.seq), payloadText: r.payload_text, prevHash: r.prev_hash, hash: r.hash })));
        out.push({ chain: c, count: rows.length, ok: v.brokenAt === null, brokenAt: v.brokenAt, reason: v.reason });
      }
      await this.audit.record(tx, { tenantId: null, userId: a.userId, roles: ['platform_admin'], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId }, { action: 'platform.audit.verify', resource: { type: 'audit_chain', id: chain ?? null }, outcome: 'success', diff: { after: { chains: out.length, broken: out.filter((x) => !x.ok).length } } });
      return { chains: out, allOk: out.every((x) => x.ok), checkedAt: new Date().toISOString() };
    });
  }

  async auditStats() {
    return this.db.withPlatform(async (tx) => {
      const r = (await tx.query(`SELECT count(*)::text AS n, min(occurred_at) AS oldest, count(DISTINCT chain)::text AS chains FROM audit.audit_log`)).rows[0];
      return { total: Number(r.n), chains: Number(r.chains), oldest: r.oldest ? r.oldest.toISOString() : null };
    });
  }

  async auditCsv(a: ActorLike, f: AuditFilter): Promise<string> {
    const rows = await this.auditList(a, { ...f, limit: 500 });
    const esc = (v: unknown) => {
      let t = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // evita fórmula ao abrir no Excel
      return /[",\n;]/.test(t) || t.startsWith("'") ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const head = ['id', 'cadeia', 'seq', 'data', 'condominio', 'acao', 'recurso', 'recurso_id', 'resultado', 'usuario', 'ip'];
    const lines = rows.map((r) => [r.id, r.chain, r.seq, r.occurredAt, r.tenantId, r.action, r.resourceType, r.resourceId, r.outcome, r.actorUserId, r.ip].map(esc).join(','));
    await this.db.withPlatform((tx) => this.audit.record(tx, { tenantId: null, userId: a.userId, roles: ['platform_admin'], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId }, { action: 'platform.audit.export', resource: { type: 'audit_log', id: null }, outcome: 'success', diff: { after: { rows: rows.length, filter: f as unknown as Record<string, unknown> } } }));
    return [head.join(','), ...lines].join('\n');
  }
}

export interface ActorLike { userId: string | null; ip: string; userAgent: string; sessionId: string | null }
export interface AuditFilter { tenantId?: string; action?: string; actor?: string; outcome?: string; from?: string; to?: string; limit?: number }
