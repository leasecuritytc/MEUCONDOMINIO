import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { WO_STATUS_LABELS, type AssignedWorkOrder, type CurrentTenantResponse, formatDateTimeBR } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';
import { EmptyState } from '@/components/ui/empty-state';

export const metadata: Metadata = { title: 'Minhas ordens de serviço — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

export default async function MyWorkOrdersPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('maintenance.assigned')) redirect('/inicio');
  const r = await apiGet<AssignedWorkOrder[]>('/maintenance/assigned');
  const list = r.ok ? r.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-4 px-4 py-8">
      <PageHeader title="Minhas ordens de serviço" subtitle={me.data.tenant?.legalName} />
      <Link href="/campo" className="flex min-h-[56px] items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2">
        Abrir o app de campo (funciona sem sinal)
      </Link>
      <ul className="space-y-2">
        {list.map((w) => (
          <li key={w.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <Link href={`/minhas-os/${w.id}`} className="font-medium underline">
              OS {w.protocol} · {w.title}
            </Link>
            <p className="text-sm text-ink-muted">
              {WO_STATUS_LABELS[w.status]}
              {w.assetName ? ` · ${w.assetName}` : ''}
              {w.scheduledFor ? ` · visita ${formatDateTimeBR(w.scheduledFor)}` : ''}
            </p>
          </li>
        ))}
        {list.length === 0 && (
          <li>
            <EmptyState art="manutencao" title="Nenhuma ordem de serviço atribuída a você">Quando a administração enviar uma OS, ela aparece aqui e no app de campo.</EmptyState>
          </li>
        )}
      </ul>
    </main>
  );
}
