import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { computeIss, nfseEligible } from '@s3c/contracts';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import { FiscalError, nfseAdapter } from './fiscal.ports';

export interface FiscalActor { userId: string | null; ip: string; userAgent: string; sessionId: string | null }
const invalid = (message: string) => new BadRequestException({ code: 'VALIDATION', message });
const conflict = (message: string) => new ConflictException({ code: 'CONFLICT', message });

interface Row { id: string; tenant_id: string; status: string; nfse_status: string; nfse_attempts: number; nfse_number: string | null; total_cents: string; paid_cents: string | null; cycle: string; external_reference: string; legal_name: string; cnpj: string }

@Injectable()
export class NfseService {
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
  private log(tx: pg.PoolClient, a: FiscalActor, tenantId: string | null, action: string, id: string, diff?: Record<string, unknown>) {
    return this.audit.record(tx, { userId: a.userId, roles: a.userId ? ['platform_admin'] : [], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId, tenantId }, { action, resource: { type: 'platform_invoice', id }, outcome: 'success', diff: diff ? { after: diff } : undefined });
  }
  private async config(tx: pg.PoolClient): Promise<{ serviceCode?: string; issRateBp?: number; emitOn: 'issue' | 'payment' } | null> {
    const c = (await tx.query<{ nfse: { serviceCode?: string; issRateBp?: number; emitOn?: 'issue' | 'payment' } }>(`SELECT nfse FROM app.platform_asaas_config`)).rows[0];
    return c ? { serviceCode: c.nfse.serviceCode, issRateBp: c.nfse.issRateBp, emitOn: c.nfse.emitOn ?? 'payment' } : null;
  }

  /** Emite a NFS-e de uma fatura. `force` = reenvio manual (ignora o limite de tentativas). Devolve o número ou lança o motivo. */
  async emit(a: FiscalActor, invoiceId: string, force = false): Promise<{ number: string }> {
    const ctx = await this.plat(async (tx) => {
      const cfg = await this.config(tx);
      if (!cfg) throw conflict('Configure a conta Asaas da SECURITY3C (inclui os dados da NFS-e)');
      const i = (await tx.query<Row>(`SELECT i.id, i.tenant_id, i.status, i.nfse_status, i.nfse_attempts, i.nfse_number, i.total_cents::text, i.paid_cents::text, i.cycle, i.external_reference, t.legal_name, t.cnpj FROM app.platform_invoices i JOIN app.tenants t ON t.id=i.tenant_id WHERE i.id=$1`, [invoiceId])).rows[0];
      if (!i) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Fatura não encontrada' });
      if (i.nfse_status === 'authorized' && i.nfse_number) return { done: i.nfse_number as string, i: null, cfg: null };
      if (!nfseEligible({ status: i.status, nfseStatus: i.nfse_status, attempts: i.nfse_attempts, emitOn: cfg.emitOn }, force)) throw conflict(cfg.emitOn === 'payment' ? 'A nota é emitida quando a fatura é paga' : 'A fatura não está em situação de emitir nota');
      return { done: null, i, cfg };
    });
    if (ctx.done) return { number: ctx.done };
    const { i, cfg } = ctx;
    if (!i || !cfg) throw conflict('Fatura indisponível');
    const value = Number(i.paid_cents ?? i.total_cents);
    try {
      if (!cfg.serviceCode) throw new FiscalError('Informe o código de serviço da NFS-e na configuração da conta Asaas');
      const r = await nfseAdapter().emit({ reference: i.external_reference, takerName: i.legal_name, takerCnpj: i.cnpj, valueCents: value, serviceCode: cfg.serviceCode, issRateBp: cfg.issRateBp ?? 0, description: `Licença da plataforma SECURITY3C, ciclo ${i.cycle}` });
      await this.plat(async (tx) => {
        await tx.query(
          `UPDATE app.platform_invoices SET nfse_status='authorized', nfse_number=$2, nfse_verification=$3, nfse_pdf_url=$4, nfse_issued_at=now(), nfse_iss_cents=$5, nfse_error=NULL, nfse_attempts=nfse_attempts+1, updated_at=now()
           WHERE id=$1 AND nfse_status <> 'authorized'`,
          [invoiceId, r.number, r.verification, r.pdfUrl, computeIss(value, cfg.issRateBp ?? 0)],
        );
        await this.log(tx, a, i.tenant_id, 'platform.billing.nfse.emit', invoiceId, { number: r.number, issCents: computeIss(value, cfg.issRateBp ?? 0) });
      });
      return { number: r.number };
    } catch (e) {
      const msg = (e instanceof FiscalError ? e.message : 'Falha ao emitir a NFS-e').slice(0, 300);
      await this.plat(async (tx) => {
        await tx.query(`UPDATE app.platform_invoices SET nfse_status='error', nfse_error=$2, nfse_attempts=nfse_attempts+1, updated_at=now() WHERE id=$1 AND nfse_status <> 'authorized'`, [invoiceId, msg]);
        await this.log(tx, a, i.tenant_id, 'platform.billing.nfse.error', invoiceId, { error: msg });
      });
      throw invalid(msg);
    }
  }

  /** Emite todas as notas pendentes (respeitando o limite de tentativas). */
  async emitPending(a: FiscalActor): Promise<{ emitted: number; failed: number }> {
    const ids = await this.plat(async (tx) => {
      const cfg = await this.config(tx);
      if (!cfg) return [] as string[];
      const rows = (await tx.query<{ id: string; status: string; nfse_status: string; nfse_attempts: number }>(`SELECT id, status, nfse_status, nfse_attempts FROM app.platform_invoices WHERE nfse_status IN ('pending','scheduled','error') AND status NOT IN ('draft','cancelled','credited') ORDER BY created_at LIMIT 200`)).rows;
      return rows.filter((r) => nfseEligible({ status: r.status, nfseStatus: r.nfse_status, attempts: r.nfse_attempts, emitOn: cfg.emitOn })).map((r) => r.id);
    });
    let emitted = 0;
    let failed = 0;
    for (const id of ids) {
      try { await this.emit(a, id); emitted++; } catch { failed++; }
    }
    return { emitted, failed };
  }

  /** Melhor esforço depois de pagamento/emissão: nunca derruba o fluxo da fatura. */
  async emitSilently(a: FiscalActor, invoiceId: string): Promise<void> {
    try { await this.emit(a, invoiceId); } catch { /* fica registrado em nfse_error; o superadmin reenvia */ }
  }

  /** Fatura cancelada ou creditada: cancela a nota, se houver. Falha no cancelamento fica registrada para ação manual. */
  async cancelFor(a: FiscalActor, invoiceId: string, reason: string): Promise<void> {
    const inv = await this.plat(async (tx) => (await tx.query<{ tenant_id: string; nfse_status: string; nfse_number: string | null }>(`SELECT tenant_id, nfse_status, nfse_number FROM app.platform_invoices WHERE id=$1`, [invoiceId])).rows[0]);
    if (!inv || inv.nfse_status !== 'authorized' || !inv.nfse_number) return;
    try {
      await nfseAdapter().cancel(inv.nfse_number, reason);
      await this.plat(async (tx) => {
        await tx.query(`UPDATE app.platform_invoices SET nfse_status='cancelled', nfse_cancel_reason=$2, updated_at=now() WHERE id=$1`, [invoiceId, reason.slice(0, 300)]);
        await this.log(tx, a, inv.tenant_id, 'platform.billing.nfse.cancel', invoiceId, { number: inv.nfse_number });
      });
    } catch (e) {
      const msg = `Cancele a NFS-e ${inv.nfse_number} na prefeitura: ${(e instanceof FiscalError ? e.message : 'falha no cancelamento').slice(0, 200)}`;
      await this.plat((tx) => tx.query(`UPDATE app.platform_invoices SET nfse_error=$2, updated_at=now() WHERE id=$1`, [invoiceId, msg]));
    }
  }
}
