import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LGPD_KIND_LABELS, LGPD_STATUS_LABELS, type CurrentTenantResponse, type LgpdRequestView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { LgpdRequestForm } from '@/components/lgpd/forms';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Meus dados e privacidade — Meu Condomínio' };
export const dynamic = 'force-dynamic';

const day = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

export default async function LgpdPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('lgpd.request')) redirect('/inicio');
  const list = await apiGet<LgpdRequestView[]>('/lgpd/requests/mine');
  const manage = me.data.permissions.includes('lgpd.manage');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Meus dados e privacidade" subtitle={me.data.tenant?.legalName} />
      <p className="text-sm text-ink-muted">Você pode pedir acesso, correção, portabilidade ou anonimização dos seus dados (LGPD, art. 18). O CPF aparece sempre mascarado. O histórico financeiro é mantido por obrigação legal.</p>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary" href="/api/bff/lgpd/me/export" download="meus-dados.json">
          Baixar uma cópia dos meus dados
        </a>
        {manage && (
          <Link href="/lgpd/solicitacoes" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
            Pedidos dos titulares
          </Link>
        )}
        {manage && (
          <Link href="/lgpd/incidentes" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
            Incidentes de segurança
          </Link>
        )}
      </div>
      <LgpdRequestForm />
      <section aria-labelledby="meus">
        <h2 id="meus" className="mb-2 text-lg font-semibold">Meus pedidos</h2>
        <ul className="space-y-2">
          {(list.ok ? list.data : []).map((r) => (
            <li key={r.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <p className="font-medium">{LGPD_KIND_LABELS[r.kind]} · {LGPD_STATUS_LABELS[r.status]}</p>
              <p className="text-sm text-ink-muted">Aberto em {day(r.openedAt)} · resposta até {day(r.dueOn)}</p>
              {r.resolution && <p className="mt-1 text-sm">Resposta: {r.resolution}</p>}
            </li>
          ))}
          {list.ok && list.data.length === 0 && <li className="text-sm text-ink-muted">Nenhum pedido ainda.</li>}
        </ul>
      </section>
    </main>
  );
}
