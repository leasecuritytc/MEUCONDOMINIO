import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CATALOG_KIND_LABELS, entitlementsFor, type CatalogKind, type ContractView, type InvoiceView, type PlatformTenantListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { ContractForm, GraceForm, ReasonButton } from '@/components/billing/forms';
import { InvBadge, bp, brl, day } from '@/components/billing/common';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Contrato do condomínio — S3C Condo' };
export const dynamic = 'force-dynamic';

interface CatItem { code: string; kind: CatalogKind; name: string; unitPriceCents: number; retired: boolean }

export default async function TenantBillingPage({ params }: { params: { tenantId: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.tenantId)) notFound();
  const here = `/superadmin/billing/${params.tenantId}`;
  const [tenants, contracts, catalog, invoices] = await Promise.all([
    platformGet<PlatformTenantListItem[]>('/platform/tenants', here),
    platformGet<ContractView[]>(`/platform/billing/tenants/${params.tenantId}/contracts`, here),
    platformGet<CatItem[]>('/platform/billing/catalog', here),
    platformGet<InvoiceView[]>(`/platform/billing/invoices?tenantId=${params.tenantId}`, here),
  ]);
  const t = tenants.find((x) => x.id === params.tenantId);
  if (!t) notFound();
  const cur = contracts.find((c) => c.current);
  const options = catalog.filter((c) => !c.retired).map((c) => ({ code: c.code, kind: c.kind, name: c.name, priceLabel: brl(c.unitPriceCents) }));
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title={t.legalName} subtitle="Contrato e cobrança" back="/superadmin/billing" />
      {cur && (
        <section aria-labelledby="vig" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
          <h2 id="vig" className="text-lg font-semibold">Contrato vigente: versão {cur.version}</h2>
          <p className="text-sm text-ink-muted">
            {cur.unitsContracted} unidades · desconto {bp(cur.discountBp)} · vence todo dia {cur.billingDay} · atraso {cur.pastDueDays}d, restrição {cur.restrictedDays}d, suspensão {cur.suspendedDays}d
          </p>
          <ul className="mt-2 text-sm">
            {cur.items.map((i) => (
              <li key={i.code}>{i.name} ({CATALOG_KIND_LABELS[i.kind]}) × {i.qty ?? 1}</li>
            ))}
          </ul>
          <p className="mt-1 text-sm text-ink-muted">Libera: {entitlementsFor(cur.items).join(', ') || 'nada além do básico'}</p>
          <p className="text-sm">{cur.acceptedAt ? `Aceito por ${cur.acceptedByName} em ${new Date(cur.acceptedAt).toLocaleDateString('pt-BR')}` : 'Aguardando o aceite do síndico'}</p>
        </section>
      )}
      <ContractForm tenantId={params.tenantId} catalog={options} isFirst={!cur} defaults={{ units: cur?.unitsContracted ?? t.contractedUnits, discountBp: cur?.discountBp ?? 0, billingDay: cur?.billingDay ?? 10, codes: cur?.items.map((i) => i.code) ?? [] }} />
      {cur && (
        <section aria-labelledby="car" className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <h2 id="car" className="text-lg font-semibold">Carência e cancelamento</h2>
          <GraceForm tenantId={params.tenantId} />
          <ReasonButton path={`platform/billing/tenants/${params.tenantId}/cancel`} label="Cancelar assinatura" />
        </section>
      )}
      <section aria-labelledby="hist">
        <h2 id="hist" className="mb-2 text-lg font-semibold">Histórico de versões</h2>
        <ul className="space-y-1 text-sm">
          {contracts.map((c) => (
            <li key={c.version}>Versão {c.version}: {c.unitsContracted} unidades, {c.items.length} itens, criada em {new Date(c.createdAt).toLocaleDateString('pt-BR')}{c.current ? ' (vigente)' : ''}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="fat">
        <h2 id="fat" className="mb-2 text-lg font-semibold">Faturas</h2>
        <ul className="space-y-1 text-sm">
          {invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2"><span>{i.cycle} · {brl(i.totalCents)} · vence {day(i.dueDate)}</span><InvBadge status={i.status} /></li>
          ))}
          {invoices.length === 0 && <li className="text-ink-muted">Nenhuma fatura.</li>}
        </ul>
      </section>
    </main>
  );
}
