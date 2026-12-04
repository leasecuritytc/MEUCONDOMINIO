import type { Metadata } from 'next';
import { formatDateTimeBR, PIX_KEY_LABELS, TRANSFER_STATUS_LABELS, type PlatformTenantListItem, type ResellerView, type TransferView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { ActionButton, ReasonButton } from '@/components/billing/forms';
import { LinkForm, ResellerForm } from '@/components/billing/commission-forms';
import { bp, brl, day } from '@/components/billing/common';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Comissões — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function CommissionsPage() {
  const [resellers, transfers, tenants] = await Promise.all([
    platformGet<ResellerView[]>('/platform/commissions/resellers', '/superadmin/comissoes'),
    platformGet<TransferView[]>('/platform/commissions/transfers', '/superadmin/comissoes'),
    platformGet<PlatformTenantListItem[]>('/platform/tenants', '/superadmin/comissoes'),
  ]);
  const open = new Set(transfers.filter((t) => ['pending_approval', 'processing', 'failed'].includes(t.status)).map((t) => t.resellerId));
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Comissões de revendedores" subtitle="Repasse em modo de teste (mock)" back="/superadmin" />
      <p className="text-sm text-ink-muted">
        A comissão nasce quando a fatura do condomínio é paga. O repasse sai da conta Asaas da SECURITY3C, só depois da sua aprovação, e pede senha e código do autenticador de novo.
      </p>
      <ActionButton path="platform/commissions/accrue" label="Recalcular comissões das faturas pagas" />
      <section aria-labelledby="rev" className="space-y-3">
        <h2 id="rev" className="text-lg font-semibold">Revendedores</h2>
        {resellers.map((r) => (
          <article key={r.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <p className="font-medium">{r.name}{r.endedAt && <span className="ml-2 text-sm text-ink-muted">(encerrado)</span>}</p>
            <p className="text-sm text-ink-muted">Pix {PIX_KEY_LABELS[r.pixKeyType]} {r.pixKeyMasked} · comissão padrão {bp(r.defaultCommissionBp)}</p>
            <p className="mt-1 text-sm tabular-nums">A repassar {brl(r.accruedCents)} · em repasse {brl(r.inTransferCents)} · já repassado {brl(r.paidCents)}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {r.tenants.map((t) => (
                <li key={t.linkId} className="flex flex-wrap items-center gap-2">
                  <span>{t.tenantName} · {bp(t.commissionBp)} desde {day(t.startedOn)}{t.endedOn ? ` até ${day(t.endedOn)}` : ''}</span>
                  {!t.endedOn && <ReasonButton path={`platform/commissions/links/${t.linkId}/end`} label="Encerrar vínculo" />}
                </li>
              ))}
            </ul>
            {!r.endedAt && (
              <>
                <LinkForm resellerId={r.id} tenants={tenants.map((t) => ({ id: t.id, name: t.legalName }))} />
                <div className="mt-2 flex flex-wrap gap-2">
                  {!open.has(r.id) && r.accruedCents > 0 && <ActionButton path="platform/commissions/transfers" body={{ resellerId: r.id }} label="Propor repasse" kind="primary" />}
                  <ReasonButton path={`platform/commissions/resellers/${r.id}/end`} label="Encerrar revendedor" />
                </div>
              </>
            )}
          </article>
        ))}
        {resellers.length === 0 && <p className="text-sm text-ink-muted">Nenhum revendedor.</p>}
      </section>
      <section aria-labelledby="rep" className="space-y-3">
        <h2 id="rep" className="text-lg font-semibold">Repasses</h2>
        {transfers.map((t) => (
          <article key={t.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4 text-sm">
            <p className="font-medium">{t.resellerName} · {brl(t.amountCents)} · {TRANSFER_STATUS_LABELS[t.status]}</p>
            <p className="text-ink-muted">{t.entriesCount} comissões · Pix {t.pixKeyMasked} · proposto em {formatDateTimeBR(t.requestedAt)}{t.requestedByName ? ` por ${t.requestedByName}` : ''}</p>
            {t.approvedAt && <p className="text-ink-muted">Aprovado em {formatDateTimeBR(t.approvedAt)}{t.approvedByName ? ` por ${t.approvedByName}` : ''}{t.providerId ? ` · protocolo ${t.providerId}` : ''}</p>}
            {t.failure && <p role="alert" className="text-danger">Falhou: {t.failure}</p>}
            {t.cancelReason && <p>Motivo do cancelamento: {t.cancelReason}</p>}
            {(t.status === 'pending_approval' || t.status === 'failed') && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <ActionButton path={`platform/commissions/transfers/${t.id}/approve`} label={t.status === 'failed' ? 'Tentar de novo (pede senha e código)' : 'Aprovar e repassar (pede senha e código)'} kind="primary" />
                <ReasonButton path={`platform/commissions/transfers/${t.id}/cancel`} label="Cancelar" />
              </div>
            )}
          </article>
        ))}
        {transfers.length === 0 && <p className="text-sm text-ink-muted">Nenhum repasse.</p>}
      </section>
      <ResellerForm />
    </main>
  );
}
