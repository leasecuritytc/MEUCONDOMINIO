import type { Metadata } from 'next';
import Link from 'next/link';
import { WO_ORIGIN_LABELS, WO_STATUSES, WO_STATUS_LABELS, TICKET_PRIORITY_LABELS, type WorkOrderListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { WoBadge, brl, dateTime, navLink } from '@/components/maintenance/common';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Ordens de serviço — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function WorkOrdersPage({ searchParams }: { searchParams: { status?: string } }) {
  await requireMaintenance('/manutencao/ordens');
  const status = WO_STATUSES.find((s) => s === searchParams.status);
  const r = await apiGet<WorkOrderListItem[]>(`/maintenance/work-orders${status ? `?status=${status}` : ''}`);
  const list = r.ok ? r.data : [];
  const chip = (on: boolean) => `inline-flex min-h-[44px] items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-primary bg-primary text-white' : 'border-ink-muted/30'}`;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-4 px-4 py-8">
      <PageHeader title="Ordens de serviço" subtitle="Preventivas, corretivas e melhorias" back="/manutencao" />
      <Link href="/manutencao/ordens/nova" className={`${navLink} w-fit`}>Nova OS</Link>
      <nav aria-label="Filtro por situação" className="flex flex-wrap gap-2">
        <Link href="/manutencao/ordens" className={chip(!status)}>Todas</Link>
        {(['draft', 'quoting', 'awaiting_approval', 'approved', 'scheduled', 'in_progress', 'completed'] as const).map((s) => (
          <Link key={s} href={`/manutencao/ordens?status=${s}`} className={chip(status === s)} aria-current={status === s ? 'true' : undefined}>
            {WO_STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      {list.length === 0 && <p className="text-sm text-ink-muted">Nenhuma ordem de serviço.</p>}
      <ul className="space-y-2">
        {list.map((o) => (
          <li key={o.id}>
            <Link href={`/manutencao/ordens/${o.id}`} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  OS {o.protocol} · {o.title}
                </p>
                <WoBadge status={o.status} />
              </div>
              <p className="text-sm text-ink-muted">
                {WO_ORIGIN_LABELS[o.origin]} · prioridade {TICKET_PRIORITY_LABELS[o.priority].toLowerCase()}
                {o.assetName ? ` · ${o.assetName}` : ''}
                {o.supplierName ? ` · ${o.supplierName}` : ''}
                {o.estimatedCents ? ` · ${brl(o.estimatedCents)}` : ''}
                {o.scheduledFor ? ` · visita ${dateTime(o.scheduledFor)}` : ''}
                {o.inWarranty ? ' · em garantia' : ''}
                {o.ticketProtocol ? ` · chamado ${o.ticketProtocol}` : ''}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
