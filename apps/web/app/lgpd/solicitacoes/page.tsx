import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LGPD_KIND_LABELS, LGPD_STATUS_LABELS, ROPA, type CurrentTenantResponse, type LgpdRequestView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { LgpdResolveForm } from '@/components/lgpd/forms';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Pedidos dos titulares — Meu Condomínio' };
export const dynamic = 'force-dynamic';

const day = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

export default async function LgpdManagePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/lgpd/solicitacoes');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('lgpd.manage')) redirect('/lgpd');
  const list = await apiGet<LgpdRequestView[]>('/lgpd/requests');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Pedidos dos titulares" subtitle="Prazo de resposta: 15 dias" back="/lgpd" />
      <ul className="space-y-2">
        {(list.ok ? list.data : []).map((r) => (
          <li key={r.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <p className="font-medium">
              {LGPD_KIND_LABELS[r.kind]} · {r.requesterName} · {LGPD_STATUS_LABELS[r.status]}
              {r.overdue && <span className="ml-2 text-danger"><span aria-hidden="true">⚠ </span>prazo vencido</span>}
            </p>
            <p className="text-sm text-ink-muted">Aberto em {day(r.openedAt)} · responder até {day(r.dueOn)}</p>
            <p className="mt-1 text-sm">{r.description}</p>
            {r.resolution ? <p className="mt-1 text-sm">Resposta: {r.resolution}{r.anonymized ? ' (dados anonimizados)' : ''}</p> : <LgpdResolveForm id={r.id} kind={r.kind} status={r.status} />}
          </li>
        ))}
        {list.ok && list.data.length === 0 && <li className="text-sm text-ink-muted">Nenhum pedido.</li>}
      </ul>
      <section aria-labelledby="ropa" className="space-y-2">
        <h2 id="ropa" className="text-lg font-semibold">Como tratamos os dados</h2>
        <ul className="space-y-2 text-sm">
          {ROPA.map((a) => (
            <li key={a.code} className="rounded-lg border border-ink-muted/15 p-3">
              <p className="font-medium">{a.name}</p>
              <p className="text-ink-muted">{a.purpose}. Base legal: {a.legalBasis}. Dados: {a.data.join(', ')}. Guarda: {a.retention}.</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
