import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { maskPixKey, payoutPlan, type PixKeyType, type ResellerView, type TransferStatus, type TransferView } from '@s3c/contracts';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { decryptPII, encryptPII } from '../common/pii';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import { FiscalError, payoutAdapter } from './fiscal.ports';
import type { FiscalActor } from './nfse.service';

const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });
const notFound = (message: string) => new NotFoundException({ code: 'NOT_FOUND', message });

/** Repasse "em processamento" há mais que isto pode ser retomado (a chave de idempotência evita pagar duas vezes). */
const STALE_PROCESSING_MIN = 10;

@Injectable()
export class CommissionsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private async plat<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withPlatform(fn);
    } catch (err) {
      mapPgError(err);
    }
  }
  private log(tx: pg.PoolClient, a: FiscalActor, action: string, type: string, id: string, diff?: Record<string, unknown>) {
    return this.audit.record(tx, { userId: a.userId, roles: a.userId ? ['platform_admin'] : [], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId, tenantId: null }, { action, resource: { type, id }, outcome: 'success', diff: diff ? { after: diff } : undefined });
  }

  // ---------- Acúmulo ----------

  /** Gera a comissão das faturas pagas que ainda não têm (idempotente: uma por fatura). Vale o vínculo vigente na data do pagamento (a mesma data gravada pelo webhook, no fuso do banco). */
  async accrue(tx: pg.PoolClient, invoiceId?: string): Promise<number> {
    const r = await tx.query(
      `INSERT INTO app.commission_entries (tenant_id, invoice_id, reseller_id, base_cents, commission_bp, amount_cents)
       SELECT i.tenant_id, i.id, rt.reseller_id, coalesce(i.paid_cents, i.total_cents), rt.commission_bp, (coalesce(i.paid_cents, i.total_cents) * rt.commission_bp + 5000) / 10000
         FROM app.platform_invoices i
         JOIN app.reseller_tenants rt ON rt.tenant_id = i.tenant_id
          AND rt.started_on <= i.paid_at::date
          AND (rt.ended_on IS NULL OR rt.ended_on > i.paid_at::date)
        WHERE i.status IN ('paid','paid_late') AND ($1::uuid IS NULL OR i.id = $1)
          AND (coalesce(i.paid_cents, i.total_cents) * rt.commission_bp + 5000) / 10000 > 0
       ON CONFLICT (invoice_id) DO NOTHING`,
      [invoiceId ?? null],
    );
    return r.rowCount ?? 0;
  }
  async accrueAll(a: FiscalActor): Promise<{ created: number }> {
    return this.plat(async (tx) => {
      const created = await this.accrue(tx);
      if (created) await this.log(tx, a, 'platform.commission.accrue', 'commission', 'sweep', { created });
      return { created };
    });
  }
  /** Fatura cancelada ou creditada: a comissão ainda não repassada é cancelada. Já repassada exige ajuste manual (fica no aviso). */
  async reverse(tx: pg.PoolClient, a: FiscalActor, invoiceId: string, reason: string): Promise<{ manual: boolean }> {
    const r = await tx.query<{ id: string; status: string }>(`SELECT id, status FROM app.commission_entries WHERE invoice_id=$1 FOR UPDATE`, [invoiceId]);
    const e = r.rows[0];
    if (!e) return { manual: false };
    if (e.status === 'accrued') {
      await tx.query(`UPDATE app.commission_entries SET status='cancelled', cancel_reason=$2 WHERE id=$1`, [e.id, reason.slice(0, 300)]);
      await this.log(tx, a, 'platform.commission.reverse', 'commission_entry', e.id, { reason });
      return { manual: false };
    }
    return { manual: e.status === 'paid' || e.status === 'in_transfer' };
  }

  // ---------- Revendedores ----------

  async resellers(): Promise<ResellerView[]> {
    return this.plat(async (tx) => {
      const rs = (await tx.query<{ id: string; name: string; document: string; pix_key_type: PixKeyType; pix_key_last4: string; default_commission_bp: number; ended_at: Date | null; ended_reason: string | null; accrued: string; in_transfer: string; paid: string }>(
        `SELECT r.id, r.name, r.document, r.pix_key_type, r.pix_key_last4, r.default_commission_bp, r.ended_at, r.ended_reason,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.status='accrued'),0)::text AS accrued,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.status='in_transfer'),0)::text AS in_transfer,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.status='paid'),0)::text AS paid
           FROM app.resellers r LEFT JOIN app.commission_entries e ON e.reseller_id=r.id GROUP BY r.id ORDER BY (r.ended_at IS NOT NULL), r.name`)).rows;
      const links = (await tx.query<{ id: string; reseller_id: string; tenant_id: string; legal_name: string; commission_bp: number; started_on: string; ended_on: string | null }>(
        `SELECT l.id, l.reseller_id, l.tenant_id, t.legal_name, l.commission_bp, l.started_on::text, l.ended_on::text FROM app.reseller_tenants l JOIN app.tenants t ON t.id=l.tenant_id ORDER BY l.started_on DESC`)).rows;
      return rs.map((r) => ({
        id: r.id, name: r.name, document: r.document, pixKeyType: r.pix_key_type, pixKeyMasked: maskPixKey(r.pix_key_last4), defaultCommissionBp: r.default_commission_bp, endedAt: r.ended_at?.toISOString() ?? null, endedReason: r.ended_reason,
        tenants: links.filter((l) => l.reseller_id === r.id).map((l) => ({ linkId: l.id, tenantId: l.tenant_id, tenantName: l.legal_name, commissionBp: l.commission_bp, startedOn: l.started_on, endedOn: l.ended_on })),
        accruedCents: Number(r.accrued), inTransferCents: Number(r.in_transfer), paidCents: Number(r.paid),
      }));
    });
  }

  async createReseller(a: FiscalActor, i: { name: string; document: string; defaultCommissionBp: number; pixKeyType: PixKeyType; pixKey: string }): Promise<{ id: string }> {
    return this.plat(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO app.resellers (name, document, pix_key_type, pix_key_enc, pix_key_last4, default_commission_bp, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [i.name, i.document, i.pixKeyType, encryptPII(i.pixKey.trim()), i.pixKey.trim().slice(-4), i.defaultCommissionBp, a.userId],
      );
      // Nunca a chave Pix nem o documento completo na auditoria.
      await this.log(tx, a, 'platform.reseller.create', 'reseller', r.rows[0]!.id, { name: i.name, commissionBp: i.defaultCommissionBp });
      return { id: r.rows[0]!.id };
    });
  }

  private async openTransfer(tx: pg.PoolClient, resellerId: string): Promise<boolean> {
    return ((await tx.query(`SELECT 1 FROM app.commission_transfers WHERE reseller_id=$1 AND status IN ('pending_approval','processing','failed')`, [resellerId])).rowCount ?? 0) > 0;
  }

  async changePix(a: FiscalActor, id: string, i: { pixKeyType: PixKeyType; pixKey: string }): Promise<void> {
    await this.plat(async (tx) => {
      const r = (await tx.query(`SELECT id FROM app.resellers WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!r) throw notFound('Revendedor não encontrado');
      if (await this.openTransfer(tx, id)) throw conflict('Há um repasse em aberto: conclua ou cancele antes de trocar a chave Pix');
      await tx.query(`UPDATE app.resellers SET pix_key_type=$2, pix_key_enc=$3, pix_key_last4=$4 WHERE id=$1`, [id, i.pixKeyType, encryptPII(i.pixKey.trim()), i.pixKey.trim().slice(-4)]);
      await this.log(tx, a, 'platform.reseller.pix_change', 'reseller', id, { type: i.pixKeyType });
    });
  }

  async endReseller(a: FiscalActor, id: string, reason: string): Promise<void> {
    await this.plat(async (tx) => {
      const r = (await tx.query<{ ended_at: Date | null }>(`SELECT ended_at FROM app.resellers WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!r) throw notFound('Revendedor não encontrado');
      if (r.ended_at) throw conflict('O revendedor já foi encerrado');
      if (await this.openTransfer(tx, id)) throw conflict('Há um repasse em aberto: conclua ou cancele antes de encerrar');
      await tx.query(`UPDATE app.resellers SET ended_at=now(), ended_reason=$2 WHERE id=$1`, [id, reason]);
      await tx.query(`UPDATE app.reseller_tenants SET ended_on=current_date, ended_reason=$2 WHERE reseller_id=$1 AND ended_on IS NULL`, [id, `Revendedor encerrado: ${reason}`.slice(0, 300)]);
      await this.log(tx, a, 'platform.reseller.end', 'reseller', id, { reason });
    });
  }

  async link(a: FiscalActor, resellerId: string, tenantId: string, bp?: number): Promise<void> {
    await this.plat(async (tx) => {
      const r = (await tx.query<{ ended_at: Date | null; default_commission_bp: number }>(`SELECT ended_at, default_commission_bp FROM app.resellers WHERE id=$1`, [resellerId])).rows[0];
      if (!r) throw notFound('Revendedor não encontrado');
      if (r.ended_at) throw conflict('Revendedor encerrado');
      if (!(await tx.query(`SELECT 1 FROM app.tenants WHERE id=$1`, [tenantId])).rowCount) throw notFound('Condomínio não encontrado');
      const ins = await tx.query<{ id: string }>(`INSERT INTO app.reseller_tenants (reseller_id, tenant_id, commission_bp, created_by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [resellerId, tenantId, bp ?? r.default_commission_bp, a.userId]);
      if (!ins.rows[0]) throw conflict('Este condomínio já tem um revendedor vigente: encerre o vínculo atual antes');
      await this.log(tx, a, 'platform.reseller.link', 'reseller_tenant', ins.rows[0].id, { resellerId, tenantId, commissionBp: bp ?? r.default_commission_bp });
    });
  }

  async endLink(a: FiscalActor, linkId: string, reason: string): Promise<void> {
    await this.plat(async (tx) => {
      const r = await tx.query(`UPDATE app.reseller_tenants SET ended_on=current_date, ended_reason=$2 WHERE id=$1 AND ended_on IS NULL RETURNING id`, [linkId, reason]);
      if (!r.rowCount) throw notFound('Vínculo vigente não encontrado');
      await this.log(tx, a, 'platform.reseller.unlink', 'reseller_tenant', linkId, { reason });
    });
  }

  // ---------- Repasses ----------

  private static readonly T_SELECT = `SELECT t.id, t.reseller_id, r.name AS reseller_name, t.status, t.amount_cents::text, t.entries_count, t.destination_name, t.pix_key_last4, t.requested_at, ru.display_name AS requested_by_name,
      t.approved_at, au.display_name AS approved_by_name, t.executed_at, t.provider_id, t.failure, t.cancel_reason
    FROM app.commission_transfers t JOIN app.resellers r ON r.id=t.reseller_id LEFT JOIN app.users ru ON ru.id=t.requested_by LEFT JOIN app.users au ON au.id=t.approved_by`;
  private static toView(r: Record<string, any>): TransferView {
    return {
      id: r.id, resellerId: r.reseller_id, resellerName: r.reseller_name, status: r.status as TransferStatus, amountCents: Number(r.amount_cents), entriesCount: r.entries_count, destinationName: r.destination_name, pixKeyMasked: maskPixKey(r.pix_key_last4),
      requestedAt: r.requested_at.toISOString(), requestedByName: r.requested_by_name, approvedAt: r.approved_at?.toISOString() ?? null, approvedByName: r.approved_by_name, executedAt: r.executed_at?.toISOString() ?? null, providerId: r.provider_id, failure: r.failure, cancelReason: r.cancel_reason,
    };
  }
  async transfers(): Promise<TransferView[]> {
    return this.plat(async (tx) => (await tx.query(`${CommissionsService.T_SELECT} ORDER BY t.requested_at DESC LIMIT 100`)).rows.map(CommissionsService.toView));
  }

  /** Propõe o repasse de tudo que está acumulado (respeitando mínimo e teto). Não move dinheiro: depende de aprovação com MFA recente. */
  async propose(a: FiscalActor, resellerId: string): Promise<{ id: string; amountCents: number }> {
    return this.plat(async (tx) => {
      const r = (await tx.query<{ name: string; document: string; pix_key_last4: string }>(`SELECT name, document, pix_key_last4 FROM app.resellers WHERE id=$1 FOR UPDATE`, [resellerId])).rows[0];
      if (!r) throw notFound('Revendedor não encontrado');
      if (await this.openTransfer(tx, resellerId)) throw conflict('Já existe um repasse em aberto para este revendedor');
      const entries = (await tx.query<{ id: string; amount_cents: string }>(`SELECT id, amount_cents::text FROM app.commission_entries WHERE reseller_id=$1 AND status='accrued' ORDER BY accrued_at, id FOR UPDATE`, [resellerId])).rows;
      const plan = payoutPlan(entries.map((e) => ({ id: e.id, amountCents: Number(e.amount_cents) })));
      if (!plan.ok) throw conflict(plan.reason!);
      const t = (await tx.query<{ id: string }>(
        `INSERT INTO app.commission_transfers (reseller_id, amount_cents, entries_count, destination_name, destination_document, pix_key_last4, requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [resellerId, plan.totalCents, plan.ids.length, r.name, r.document, r.pix_key_last4, a.userId],
      )).rows[0]!;
      await tx.query(`UPDATE app.commission_entries SET status='in_transfer', transfer_id=$2 WHERE id = ANY($1::uuid[])`, [plan.ids, t.id]);
      await this.log(tx, a, 'platform.commission.transfer.propose', 'commission_transfer', t.id, { resellerId, amountCents: plan.totalCents, entries: plan.ids.length });
      return { id: t.id, amountCents: plan.totalCents };
    });
  }

  /** Aprova e executa. A rota exige MFA confirmado há menos de 5 minutos. A chave de idempotência é o id do repasse. */
  async approve(a: FiscalActor, id: string): Promise<{ providerId: string }> {
    const job = await this.plat(async (tx) => {
      const t = (await tx.query<{ status: TransferStatus; amount_cents: string; reseller_id: string; approved_at: Date | null; stale: boolean }>(
        `SELECT status, amount_cents::text, reseller_id, approved_at, (status='processing' AND approved_at < now() - make_interval(mins => $2)) AS stale FROM app.commission_transfers WHERE id=$1 FOR UPDATE`, [id, STALE_PROCESSING_MIN])).rows[0];
      if (!t) throw notFound('Repasse não encontrado');
      if (t.status === 'paid') throw conflict('Este repasse já foi feito');
      if (t.status === 'cancelled') throw conflict('Este repasse foi cancelado');
      if (t.status === 'processing' && !t.stale) throw conflict('Este repasse está sendo processado');
      const r = (await tx.query<{ pix_key_type: string; pix_key_enc: string; name: string }>(`SELECT pix_key_type, pix_key_enc, name FROM app.resellers WHERE id=$1`, [t.reseller_id])).rows[0]!;
      await tx.query(`UPDATE app.commission_transfers SET status='processing', approved_by=$2, approved_at=now(), failure=NULL WHERE id=$1`, [id, a.userId]);
      await this.log(tx, a, 'platform.commission.transfer.approve', 'commission_transfer', id, { amountCents: Number(t.amount_cents), stepUp: true });
      return { amount: Number(t.amount_cents), type: r.pix_key_type, key: decryptPII(r.pix_key_enc), name: r.name };
    });
    try {
      const out = await payoutAdapter().transferPix({ idempotencyKey: `commission-transfer-${id}`, valueCents: job.amount, pixKeyType: job.type, pixKey: job.key, description: 'Comissão SECURITY3C' });
      await this.plat(async (tx) => {
        await tx.query(`UPDATE app.commission_transfers SET status='paid', executed_at=now(), provider_id=$2 WHERE id=$1`, [id, out.id]);
        await tx.query(`UPDATE app.commission_entries SET status='paid' WHERE transfer_id=$1 AND status='in_transfer'`, [id]);
        await this.log(tx, a, 'platform.commission.transfer.paid', 'commission_transfer', id, { providerId: out.id, amountCents: job.amount });
      });
      return { providerId: out.id };
    } catch (e) {
      const msg = (e instanceof FiscalError ? e.message : 'Falha ao repassar').slice(0, 300);
      await this.plat(async (tx) => {
        await tx.query(`UPDATE app.commission_transfers SET status='failed', failure=$2 WHERE id=$1`, [id, msg]);
        await this.log(tx, a, 'platform.commission.transfer.fail', 'commission_transfer', id, { error: msg });
      });
      throw invalid(msg);
    }
  }

  async cancel(a: FiscalActor, id: string, reason: string): Promise<void> {
    await this.plat(async (tx) => {
      const t = (await tx.query<{ status: TransferStatus }>(`SELECT status FROM app.commission_transfers WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!t) throw notFound('Repasse não encontrado');
      if (t.status !== 'pending_approval' && t.status !== 'failed') throw conflict('Só repasse aguardando aprovação ou que falhou pode ser cancelado');
      await tx.query(`UPDATE app.commission_transfers SET status='cancelled', cancelled_at=now(), cancel_reason=$2 WHERE id=$1`, [id, reason]);
      await tx.query(`UPDATE app.commission_entries SET status='accrued', transfer_id=NULL WHERE transfer_id=$1 AND status='in_transfer'`, [id]);
      await this.log(tx, a, 'platform.commission.transfer.cancel', 'commission_transfer', id, { reason });
    });
  }
}
