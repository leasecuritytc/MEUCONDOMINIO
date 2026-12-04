import type { Metadata } from 'next';
import Link from 'next/link';
import { SUBSCRIPTION_STATUS_LABELS, type SubscriptionStatus } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { ActionButton, RunCycleForm } from '@/components/billing/forms';
import { SubBadge, Stat, brl } from '@/components/billing/common';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Receita da plataforma — Meu Condomínio' };
export const dynamic = 'force-dynamic';

interface Overview {
  mrrCents: number;
  byStatus: Record<string, number>;
  openCents: number;
  overdueCents: number;
  tenants: Array<{ tenantId: string; name: string; status: SubscriptionStatus; monthlyCents: number; unitsContracted: number; activeUnits: number; unitsAlert: boolean; accepted: boolean; graceUntil: string | null }>;
}

export default async function BillingOverviewPage() {
  const o = await platformGet<Overview>('/platform/billing/overview', '/superadmin/billing');
  const nav = 'flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent hover:border-primary';
  const now = new Date();
  const cycle = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl space-y-6 px-4 py-8">
      <PageHeader title="Receita da plataforma" subtitle="Assinaturas e faturas dos condomínios" back="/superadmin" />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Receita mensal contratada" value={brl(o.mrrCents)} />
        <Stat label="A receber" value={brl(o.openCents)} />
        <Stat label="Em atraso" value={brl(o.overdueCents)} />
        <Stat label="Assinaturas ativas" value={o.byStatus.active ?? 0} />
      </dl>
      <p className="text-sm text-ink-muted">
        {Object.entries(o.byStatus).map(([s, n]) => `${SUBSCRIPTION_STATUS_LABELS[s as SubscriptionStatus] ?? s}: ${n}`).join(' · ') || 'Nenhuma assinatura ainda.'}
      </p>
      <nav aria-label="Billing" className="flex flex-wrap gap-2">
        <Link href="/superadmin/billing/catalogo" className={nav}>Catálogo</Link>
        <Link href="/superadmin/billing/faturas" className={nav}>Faturas</Link>
        <Link href="/superadmin/billing/asaas" className={nav}>Conta Asaas da SECURITY3C</Link>
      </nav>
      <section aria-labelledby="ciclo" className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
        <h2 id="ciclo" className="text-lg font-semibold">Ciclo de cobrança</h2>
        <RunCycleForm defaultCycle={cycle} />
        <ActionButton path="platform/billing/evaluate" label="Reavaliar inadimplência de todos" />
      </section>
      <div className="overflow-x-auto rounded-xl bg-surface">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Assinaturas por condomínio</caption>
          <thead className="border-b border-ink-muted/15 text-ink-muted">
            <tr>
              <th scope="col" className="p-3 font-medium">Condomínio</th>
              <th scope="col" className="p-3 font-medium">Situação</th>
              <th scope="col" className="p-3 font-medium">Mensal</th>
              <th scope="col" className="p-3 font-medium">Unidades (ativas/contratadas)</th>
              <th scope="col" className="p-3 font-medium">Contrato</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-muted/10">
            {o.tenants.map((t) => (
              <tr key={t.tenantId}>
                <td className="p-3 font-medium">
                  <Link href={`/superadmin/billing/${t.tenantId}`} className="underline">{t.name}</Link>
                </td>
                <td className="p-3"><SubBadge status={t.status} /></td>
                <td className="p-3 tabular-nums">{brl(t.monthlyCents)}</td>
                <td className="p-3 tabular-nums">
                  {t.activeUnits}/{t.unitsContracted}
                  {t.unitsAlert && <span className="ml-2 text-danger"><span aria-hidden="true">⚠ </span>acima da tolerância</span>}
                </td>
                <td className="p-3">{t.accepted ? 'Aceito' : 'Aguardando aceite'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-ink-muted">A inadimplência nunca bloqueia acesso físico, portaria, abertura de portas nem avisos urgentes.</p>
    </main>
  );
}
