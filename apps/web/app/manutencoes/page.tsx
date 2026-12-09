import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WO_STATUS_LABELS, type CurrentTenantResponse, type PublicMaintenance } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { dateTime } from '@/components/maintenance/common';
import { apiGet } from '@/lib/api';
import { EmptyState } from '@/components/ui/empty-state';

export const metadata: Metadata = { title: 'Manutenções programadas — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** O morador vê só as áreas comuns marcadas como públicas, sem fornecedor nem valores. */
export default async function PublicMaintenancePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) redirect('/inicio');
  const r = await apiGet<PublicMaintenance[]>('/maintenance/public');
  const list = r.ok ? r.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-4 px-4 py-8">
      <PageHeader title="Manutenções programadas" subtitle={me.data.tenant?.legalName} />
      {list.length === 0 && <EmptyState art="tudo-certo" title="Nenhuma manutenção programada">Todas as áreas comuns estão liberadas.</EmptyState>}
      <ul className="space-y-2">
        {list.map((m) => (
          <li key={m.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <p className="font-semibold">{m.assetName}: {m.title}</p>
            <p className="text-sm text-ink-muted">{WO_STATUS_LABELS[m.status]}{m.scheduledFor ? ` · ${dateTime(m.scheduledFor)}` : ''}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
