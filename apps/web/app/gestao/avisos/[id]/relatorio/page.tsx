import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { DELIVERY_CHANNEL_LABELS, SKIP_REASON_LABELS, type CurrentTenantResponse, type DeliverySummary, type NoticeReport, type SkipReason } from '@s3c/contracts';
import { RetryDeliveries } from '@/components/notices/retry-deliveries';
import { formatDateTime } from '@/components/notices/badges';
import { PageHeader } from '@/components/shell/page-header';
import { Alert } from '@/components/ui/field';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Relatório do aviso — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Relatório de alcance e leitura (M03, T3.4): quem recebeu, abriu e deu ciência. */
export default async function NoticeReportPage({ params, searchParams }: { params: { id: string }; searchParams: { publicado?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('notice.publish')) redirect('/avisos');
  const r = await apiGet<NoticeReport>(`/notices/${params.id}/report`);
  if (!r.ok) notFound();
  const d = r.data;
  const dl = await apiGet<DeliverySummary[]>(`/notices/${params.id}/deliveries`);
  const deliveries = dl.ok ? dl.data : [];
  const done = d.requiresAck ? d.acknowledged : d.opened;
  const kpis: [string, number][] = [
    ['Destinatários', d.recipients],
    ['Abriram', d.opened],
    ...(d.requiresAck ? ([['Deram ciência', d.acknowledged]] as [string, number][]) : []),
    ['Sem acesso ao app', d.withoutLogin],
  ];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader title="Relatório do aviso" subtitle={d.title} back="/gestao/avisos" />
      {searchParams.publicado && (
        <div className="mb-4">
          <Alert kind="success">Aviso publicado para {d.recipients} {d.recipients === 1 ? 'pessoa' : 'pessoas'}.</Alert>
        </div>
      )}
      <p className="mb-4 text-sm text-ink-muted">Publicado em {formatDateTime(d.publishedAt)}. O público foi congelado nesse momento.</p>
      <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map(([label, n]) => (
          <div key={label} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="text-2xl font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      <div role="progressbar" aria-label={d.requiresAck ? 'Ciência' : 'Leitura'} aria-valuemin={0} aria-valuemax={d.recipients} aria-valuenow={done} className="mb-1 h-2 w-full overflow-hidden rounded-full bg-ink-muted/15">
        <div className="h-full bg-primary" style={{ width: `${d.recipients ? Math.round((done / d.recipients) * 100) : 0}%` }} />
      </div>
      <p className="mb-6 text-sm">
        {done} de {d.recipients} {d.requiresAck ? 'deram ciência' : 'leram'}
      </p>
      {deliveries.length > 0 && (
        <section aria-labelledby="canais" className="mb-6">
          <h2 id="canais" className="mb-2 font-semibold">Entrega pelos outros canais</h2>
          <ul className="divide-y divide-ink-muted/15 rounded-xl border border-ink-muted/20 bg-surface">
            {deliveries.map((c) => (
              <li key={c.channel} className="px-4 py-3 text-sm">
                <p className="font-medium">{DELIVERY_CHANNEL_LABELS[c.channel]}</p>
                <p className="text-ink-muted">
                  {c.sent} enviados{c.queued ? `, ${c.queued} na fila` : ''}{c.failed ? `, ${c.failed} com falha` : ''}{c.skipped ? `, ${c.skipped} não enviados` : ''}
                </p>
                {c.skipped > 0 && <p className="text-xs text-ink-muted">{(Object.entries(c.reasons) as [SkipReason, number][]).map(([k, n]) => `${SKIP_REASON_LABELS[k]}: ${n}`).join(' · ')}</p>}
              </li>
            ))}
          </ul>
          {deliveries.some((c) => c.failed > 0) && <RetryDeliveries noticeId={d.noticeId} />}
        </section>
      )}
      <section aria-labelledby="pendentes">
        <h2 id="pendentes" className="mb-2 font-semibold">
          {d.requiresAck ? 'Pendentes de ciência' : 'Ainda não abriram'} ({d.pending.length})
        </h2>
        {d.pending.length === 0 ? (
          <p className="text-sm text-ink-muted">Ninguém pendente.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/15 rounded-xl border border-ink-muted/20 bg-surface">
            {d.pending.map((p) => (
              <li key={p.personId} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                <span className="font-medium">{p.name}</span>
                <span className="text-ink-muted">{p.unitLabel ?? 'Sem unidade'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
