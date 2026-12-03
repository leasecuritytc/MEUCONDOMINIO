import { ConflictException, Injectable } from '@nestjs/common';
import {
  channelPlan,
  isDeliveryChannel,
  MAX_DELIVERY_ATTEMPTS,
  normalizePhoneBR,
  renderChannelMessage,
  type ChannelPrefs,
  type DeliveryChannel,
  type DeliverySummary,
  type NoticeChannel,
  type NoticePriority,
  type SkipReason,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';
import { channelAdapter, ChannelError } from './channels.port';

const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const METER: Partial<Record<DeliveryChannel, 'whatsapp_conversation' | 'sms' | 'email'>> = { whatsapp: 'whatsapp_conversation', sms: 'sms', email: 'email' };
const BATCH = 100;
const MAX_PER_CALL = 2000;

@Injectable()
export class ChannelsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  private async tx<T>(ctx: Pick<RequestContext, 'tenantId' | 'userId'>, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withTenant(ctx, fn);
    } catch (err) {
      mapPgError(err);
    }
  }

  async entitlements(tx: pg.PoolClient, tenantId: string): Promise<string[]> {
    const c = (await tx.query<{ items: { entitlements?: string[] }[] }>(`SELECT items FROM app.contracts WHERE tenant_id=$1 AND current`, [tenantId])).rows[0];
    return [...new Set((c?.items ?? []).flatMap((i) => i.entitlements ?? []))];
  }

  /** Na mesma transação da publicação: decide quem recebe por qual canal e grava a fila (ou o motivo de não enviar). */
  async enqueue(tx: pg.PoolClient, ctx: RequestContext, noticeId: string, priority: NoticePriority, channels: readonly NoticeChannel[], personIds: string[]): Promise<void> {
    const wanted = channels.filter(isDeliveryChannel);
    if (wanted.length === 0 || personIds.length === 0) return;
    const ent = await this.entitlements(tx, ctx.tenantId);
    const { rows } = await tx.query<{ id: string; email: string | null; phone: string | null; has_push: boolean; pe: boolean | null; pp: boolean | null; ps: boolean | null; pw: boolean | null }>(
      `SELECT p.id, p.email, p.phone,
              EXISTS (SELECT 1 FROM app.push_subscriptions s WHERE s.tenant_id=p.tenant_id AND s.person_id=p.id AND s.revoked_at IS NULL) AS has_push,
              pr.email AS pe, pr.push AS pp, pr.sms AS ps, pr.whatsapp AS pw
         FROM app.people p LEFT JOIN app.person_contact_prefs pr ON pr.tenant_id=p.tenant_id AND pr.person_id=p.id
        WHERE p.id = ANY($1::uuid[])`,
      [personIds],
    );
    const out: { person: string[]; channel: string[]; status: string[]; reason: (string | null)[] } = { person: [], channel: [], status: [], reason: [] };
    const tally: Record<string, number> = {};
    for (const r of rows) {
      const prefs: ChannelPrefs = { email: r.pe, push: r.pp, sms: r.ps, whatsapp: r.pw };
      for (const channel of wanted) {
        const hasContact = channel === 'email' ? !!r.email : channel === 'push' ? r.has_push : normalizePhoneBR(r.phone) !== null;
        const plan = channelPlan({ channel, priority, hasContact, prefs, entitlements: ent });
        out.person.push(r.id);
        out.channel.push(channel);
        out.status.push(plan.send ? 'queued' : 'skipped');
        out.reason.push(plan.send ? null : (plan as { reason: SkipReason }).reason);
        const k = `${channel}:${plan.send ? 'queued' : 'skipped'}`;
        tally[k] = (tally[k] ?? 0) + 1;
      }
    }
    await tx.query(
      `INSERT INTO app.notice_deliveries (tenant_id, notice_id, person_id, channel, status, skip_reason)
       SELECT $1, $2, x.person, x.channel, x.status, x.reason FROM unnest($3::uuid[], $4::text[], $5::text[], $6::text[]) AS x(person, channel, status, reason)
       ON CONFLICT DO NOTHING`,
      [ctx.tenantId, noticeId, out.person, out.channel, out.status, out.reason],
    );
    await this.audit.record(tx, ctx, { action: 'notice.delivery.enqueue', resource: { type: 'notice', id: noticeId }, outcome: 'success', diff: { after: tally } });
  }

  /** Envia o que está na fila (em lotes). Erro de um destinatário não para os demais. Nunca derruba a publicação. */
  async dispatch(ctx: RequestContext, noticeId?: string): Promise<{ sent: number; failed: number }> {
    let adapter;
    try {
      adapter = channelAdapter();
    } catch (e) {
      const msg = e instanceof ChannelError ? e.message : 'Canal indisponível';
      await this.tx(ctx, (tx) => tx.query(`UPDATE app.notice_deliveries SET error=$2 WHERE status='queued' AND ($1::uuid IS NULL OR notice_id=$1)`, [noticeId ?? null, msg.slice(0, 200)]));
      return { sent: 0, failed: 0 };
    }
    let sent = 0;
    let failed = 0;
    const perChannel: Record<string, number> = {};
    while (sent + failed < MAX_PER_CALL) {
      const n = await this.tx(ctx, async (tx) => {
        const { rows } = await tx.query<{ notice_id: string; person_id: string; channel: DeliveryChannel; title: string; body: string; priority: NoticePriority; email: string | null; phone: string | null; endpoint: string | null; condo: string }>(
          `SELECT d.notice_id, d.person_id, d.channel, n.title, n.body_markdown AS body, n.priority, p.email, p.phone, t.legal_name AS condo,
                  (SELECT s.endpoint FROM app.push_subscriptions s WHERE s.tenant_id=d.tenant_id AND s.person_id=d.person_id AND s.revoked_at IS NULL ORDER BY s.created_at DESC LIMIT 1) AS endpoint
             FROM app.notice_deliveries d
             JOIN app.notices n ON n.tenant_id=d.tenant_id AND n.id=d.notice_id
             JOIN app.people p ON p.tenant_id=d.tenant_id AND p.id=d.person_id
             JOIN app.tenants t ON t.id=d.tenant_id
            WHERE d.status='queued' AND ($1::uuid IS NULL OR d.notice_id=$1)
            ORDER BY d.queued_at LIMIT ${BATCH} FOR UPDATE OF d SKIP LOCKED`,
          [noticeId ?? null],
        );
        for (const r of rows) {
          const to = r.channel === 'email' ? r.email : r.channel === 'push' ? r.endpoint : normalizePhoneBR(r.phone);
          const msg = renderChannelMessage(r.channel, { title: r.title, bodyMarkdown: r.body, priority: r.priority, url: `${config.appUrl()}/avisos/${r.notice_id}`, condo: r.condo });
          try {
            if (!to) throw new ChannelError('Contato indisponível no momento do envio');
            const res = await adapter.send(r.channel, to, msg);
            await tx.query(`UPDATE app.notice_deliveries SET status='sent', provider_id=$4, error=NULL, attempts=attempts+1, sent_at=now() WHERE notice_id=$1 AND person_id=$2 AND channel=$3`, [r.notice_id, r.person_id, r.channel, res.providerId]);
            sent++;
            perChannel[r.channel] = (perChannel[r.channel] ?? 0) + 1;
          } catch (e) {
            failed++;
            await tx.query(`UPDATE app.notice_deliveries SET status='failed', error=$4, attempts=attempts+1 WHERE notice_id=$1 AND person_id=$2 AND channel=$3`, [r.notice_id, r.person_id, r.channel, (e instanceof Error ? e.message : 'Falha no envio').slice(0, 200)]);
          }
        }
        return rows.length;
      });
      if (n === 0) break;
    }
    if (sent + failed > 0) {
      await this.tx(ctx, (tx) => this.audit.record(tx, ctx, { action: 'notice.delivery.dispatch', resource: { type: 'notice', id: noticeId ?? null }, outcome: 'success', diff: { after: { sent, failed, ...perChannel } } }));
      // Consumo medido (WhatsApp, SMS, e-mail) para a fatura da plataforma; falha aqui não afeta o envio.
      for (const [channel, qty] of Object.entries(perChannel)) {
        const meter = METER[channel as DeliveryChannel];
        if (meter && qty > 0) await this.billing.recordUsage(ctx.tenantId, { eventId: `dispatch:${noticeId ?? 'all'}:${channel}:${Date.now()}`, meter, quantity: qty }).catch(() => undefined);
      }
    }
    return { sent, failed };
  }

  async retry(ctx: RequestContext, noticeId: string): Promise<{ sent: number; failed: number }> {
    const n = await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.notice_deliveries SET status='queued', error=NULL WHERE notice_id=$1 AND status='failed' AND attempts < $2`, [noticeId, MAX_DELIVERY_ATTEMPTS]);
      await this.audit.record(tx, ctx, { action: 'notice.delivery.retry', resource: { type: 'notice', id: noticeId }, outcome: 'success', diff: { after: { requeued: r.rowCount ?? 0 } } });
      return r.rowCount ?? 0;
    });
    if (!n) throw conflict('Não há envios com falha para tentar de novo');
    return this.dispatch(ctx, noticeId);
  }

  async summary(ctx: RequestContext, noticeId: string): Promise<DeliverySummary[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ channel: DeliveryChannel; status: string; skip_reason: SkipReason | null; n: string }>(
        `SELECT channel, status, skip_reason, count(*)::text AS n FROM app.notice_deliveries WHERE notice_id=$1 GROUP BY 1,2,3 ORDER BY 1`,
        [noticeId],
      );
      const map = new Map<string, DeliverySummary>();
      for (const r of rows) {
        const s = map.get(r.channel) ?? { channel: r.channel, queued: 0, sent: 0, failed: 0, skipped: 0, reasons: {} };
        const n = Number(r.n);
        if (r.status === 'queued') s.queued += n;
        else if (r.status === 'sent') s.sent += n;
        else if (r.status === 'failed') s.failed += n;
        else {
          s.skipped += n;
          if (r.skip_reason) s.reasons[r.skip_reason] = (s.reasons[r.skip_reason] ?? 0) + n;
        }
        map.set(r.channel, s);
      }
      return [...map.values()];
    });
  }

  // ---------- Preferências e push do próprio titular ----------

  private async myPerson(tx: pg.PoolClient, ctx: RequestContext): Promise<string> {
    const p = (await tx.query<{ id: string }>(`SELECT id FROM app.people WHERE tenant_id=$1 AND user_id=$2 AND anonymized_at IS NULL AND ended_at IS NULL ORDER BY created_at, id LIMIT 1`, [ctx.tenantId, ctx.userId])).rows[0];
    if (!p) throw conflict('Não encontramos seu cadastro neste condomínio. Fale com a administração.');
    return p.id;
  }

  async myPrefs(ctx: RequestContext) {
    return this.tx(ctx, async (tx) => {
      const id = await this.myPerson(tx, ctx);
      const r = (await tx.query<{ email: string | null; phone: string | null; pe: boolean | null; pp: boolean | null; ps: boolean | null; pw: boolean | null; push_active: boolean }>(
        `SELECT p.email, p.phone, pr.email AS pe, pr.push AS pp, pr.sms AS ps, pr.whatsapp AS pw,
                EXISTS (SELECT 1 FROM app.push_subscriptions s WHERE s.tenant_id=p.tenant_id AND s.person_id=p.id AND s.revoked_at IS NULL) AS push_active
           FROM app.people p LEFT JOIN app.person_contact_prefs pr ON pr.tenant_id=p.tenant_id AND pr.person_id=p.id WHERE p.id=$1`,
        [id],
      )).rows[0]!;
      const ent = await this.entitlements(tx, ctx.tenantId);
      return {
        prefs: { email: r.pe, push: r.pp, sms: r.ps, whatsapp: r.pw } satisfies ChannelPrefs,
        has: { email: !!r.email, sms: normalizePhoneBR(r.phone) !== null, whatsapp: normalizePhoneBR(r.phone) !== null, push: r.push_active },
        available: { email: true, push: true, sms: ent.includes('channel.sms'), whatsapp: ent.includes('channel.whatsapp') },
      };
    });
  }

  async savePrefs(ctx: RequestContext, prefs: { email: boolean; push: boolean; sms: boolean; whatsapp: boolean }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const id = await this.myPerson(tx, ctx);
      // A mesma pessoa (login) pode ter mais de um vínculo no condomínio: a escolha vale para todos.
      await tx.query(
        `INSERT INTO app.person_contact_prefs (tenant_id, person_id, email, push, sms, whatsapp, updated_by)
         SELECT p.tenant_id, p.id, $3, $4, $5, $6, $2 FROM app.people p
          WHERE p.tenant_id=$1 AND p.user_id=$2 AND p.anonymized_at IS NULL AND p.ended_at IS NULL
         ON CONFLICT (tenant_id, person_id) DO UPDATE SET email=$3, push=$4, sms=$5, whatsapp=$6, updated_by=$2, updated_at=now()`,
        [ctx.tenantId, ctx.userId, prefs.email, prefs.push, prefs.sms, prefs.whatsapp],
      );
      await this.audit.record(tx, ctx, { action: 'contact_prefs.update', resource: { type: 'person', id }, outcome: 'success', diff: { after: prefs } });
    });
  }

  async registerPush(ctx: RequestContext, s: { endpoint: string; p256dh?: string; auth?: string }): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const id = await this.myPerson(tx, ctx);
      await tx.query(
        `INSERT INTO app.push_subscriptions (tenant_id, person_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, endpoint) DO UPDATE SET person_id=$2, p256dh=$4, auth=$5, revoked_at=NULL`,
        [ctx.tenantId, id, s.endpoint, s.p256dh ?? null, s.auth ?? null],
      );
      await this.audit.record(tx, ctx, { action: 'push.subscribe', resource: { type: 'person', id }, outcome: 'success' });
    });
  }

  async revokePush(ctx: RequestContext): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const id = await this.myPerson(tx, ctx);
      await tx.query(`UPDATE app.push_subscriptions SET revoked_at=now() WHERE tenant_id=$1 AND person_id=$2 AND revoked_at IS NULL`, [ctx.tenantId, id]);
      await this.audit.record(tx, ctx, { action: 'push.unsubscribe', resource: { type: 'person', id }, outcome: 'success' });
    });
  }
}
