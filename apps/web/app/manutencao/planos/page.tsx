import type { Metadata } from 'next';
import { INTERVAL_LABELS, type AssetView, type PlanView, type SupplierView, type WorkOrderListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { day, dateTime } from '@/components/maintenance/common';
import { EndButton } from '@/components/maintenance/end-button';
import { PlanForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Planos e agenda — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function PlansPage() {
  await requireMaintenance('/manutencao/planos');
  const [plans, assets, sup, sched] = await Promise.all([
    apiGet<PlanView[]>('/maintenance/plans'),
    apiGet<AssetView[]>('/maintenance/assets'),
    apiGet<SupplierView[]>('/maintenance/suppliers'),
    apiGet<WorkOrderListItem[]>('/maintenance/work-orders?status=scheduled'),
  ]);
  const list = plans.ok ? plans.data : [];
  const due = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Planos e agenda" subtitle="Manutenção preventiva por ativo" back="/manutencao" />
      <PlanForm assets={assets.ok ? assets.data : []} suppliers={sup.ok ? sup.data : []} defaultDue={due} />
      {sched.ok && sched.data.length > 0 && (
        <section aria-labelledby="agendadas">
          <h2 id="agendadas" className="mb-2 text-lg font-semibold">Visitas agendadas</h2>
          <ul className="space-y-1 text-sm">
            {sched.data.map((o) => (
              <li key={o.id}>
                <a className="text-primary hover:underline" href={`/manutencao/ordens/${o.id}`}>
                  {o.scheduledFor ? dateTime(o.scheduledFor) : ''} · {o.title}
                </a>{' '}
                <span className="text-ink-muted">{o.supplierName ?? ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="agenda">
        <h2 id="agenda" className="mb-2 text-lg font-semibold">Agenda preventiva</h2>
        {list.length === 0 && <p className="text-sm text-ink-muted">Nenhum plano. Use um modelo do seu tipo de condomínio.</p>}
        <ul className="space-y-2">
          {list.map((p) => (
            <li key={p.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <p className="font-semibold">{p.title}</p>
              <p className="text-sm text-ink-muted">
                {p.assetName} · a cada {p.intervalCount} {INTERVAL_LABELS[p.intervalUnit][p.intervalCount === 1 ? 0 : 1]} · a OS nasce {p.leadDays} dias antes{p.supplierName ? ` · ${p.supplierName}` : ''}
              </p>
              <p className="text-sm">
                <span className="font-medium">Próximas:</span> {p.upcoming.map(day).join(' · ')}
              </p>
              <EndButton path={`maintenance/plans/${p.id}/end`} />
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
