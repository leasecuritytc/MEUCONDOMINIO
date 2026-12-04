import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TICKET_PRIORITY_LABELS, WO_STATUS_LABELS, type AssignedWorkOrder, type CurrentTenantResponse, formatDateTimeBR, describeWorkOrderEvent } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { AssignedActions } from '@/components/maintenance/assigned-actions';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Ordem de serviço — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function MyWorkOrderPage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('maintenance.assigned')) redirect('/inicio');
  const r = await apiGet<AssignedWorkOrder>(`/maintenance/assigned/${params.id}`);
  if (!r.ok) redirect('/minhas-os');
  const w = r.data;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-5 px-4 py-8">
      <PageHeader title={`OS ${w.protocol} · ${w.title}`} subtitle={`${WO_STATUS_LABELS[w.status]}${w.assetName ? ` · ${w.assetName}` : ''} · prioridade ${TICKET_PRIORITY_LABELS[w.priority]}`} back="/minhas-os" />
      {w.scheduledFor && <p className="text-sm">Visita: {formatDateTimeBR(w.scheduledFor)}</p>}
      {w.description && <p className="whitespace-pre-line text-sm">{w.description}</p>}
      {w.status === 'completed' ? <p className="rounded-lg bg-success/10 p-3 text-sm"><span aria-hidden="true">✓ </span>Serviço concluído. Aguardando a aceitação da administração.</p> : <AssignedActions wo={w} />}
      <section aria-labelledby="hist">
        <h2 id="hist" className="mb-2 text-lg font-semibold">Andamento</h2>
        <ul className="space-y-1 text-sm">
          {w.notes.map((n, i) => (
            <li key={i}><span className="text-ink-muted">{formatDateTimeBR(n.at)} · {n.actor ?? 'Sistema'}:</span> {n.text ?? describeWorkOrderEvent({ kind: n.kind })}</li>
          ))}
          {w.notes.length === 0 && <li className="text-ink-muted">Sem registros ainda.</li>}
        </ul>
      </section>
    </main>
  );
}
