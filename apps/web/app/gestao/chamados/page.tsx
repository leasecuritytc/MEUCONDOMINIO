import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { TICKET_STATUS_LABELS, TICKET_TYPES, TICKET_TYPE_LABELS, type CurrentTenantResponse, type TicketKpis, type TicketManageListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { TicketList } from '@/components/tickets/ticket-list';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Central de chamados — Meu Condomínio' };
export const dynamic = 'force-dynamic';

const SLA_FILTERS = [
  ['overdue', 'Vencidos'],
  ['due_soon', 'Vencendo'],
  ['on_time', 'No prazo'],
] as const;

/** Central de chamados (T4.4 e T4.6): indicadores e fila por prazo. */
export default async function ManageTicketsPage({ searchParams }: { searchParams: { status?: string; type?: string; sla?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/gestao/chamados');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('ticket.manage')) redirect('/chamados');
  const qs = new URLSearchParams(Object.entries(searchParams).filter(([, v]) => v) as [string, string][]).toString();
  const [kpis, items] = await Promise.all([apiGet<TicketKpis>('/tickets/kpis'), apiGet<TicketManageListItem[]>(`/tickets/manage${qs ? `?${qs}` : ''}`)]);
  const k = kpis.ok ? kpis.data : null;
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...searchParams, ...patch }).filter(([, v]) => v) as [string, string][]).toString();
    return `/gestao/chamados${p ? `?${p}` : ''}`;
  };
  const chip = (active: boolean) => `inline-flex min-h-[44px] items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${active ? 'border-primary bg-primary text-white' : 'border-ink-muted/30'}`;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader title="Central de chamados" subtitle={me.data.tenant?.legalName} back="/chamados" />
      {k && (
        <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['Em aberto', k.open],
              ['Vencidos', k.overdue],
              ['Vencendo', k.dueSoon],
              ['Resolvidos em 30 dias', k.resolved30d],
              ['Tempo médio de resolução', k.avgResolutionHours === null ? '—' : `${k.avgResolutionHours} h`],
              ['Satisfação média', k.satisfactionAvg === null ? '—' : `${k.satisfactionAvg} de 5`],
            ] as [string, number | string][]
          ).map(([l, n]) => (
            <div key={l} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <dt className="text-xs text-ink-muted">{l}</dt>
              <dd className="text-2xl font-semibold">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      <nav aria-label="Filtros" className="mb-4 flex flex-wrap gap-2">
        <Link href="/gestao/chamados" className={chip(!qs)}>
          Todos
        </Link>
        {SLA_FILTERS.map(([v, l]) => (
          <Link key={v} href={link({ sla: searchParams.sla === v ? undefined : v })} className={chip(searchParams.sla === v)} aria-current={searchParams.sla === v ? 'true' : undefined}>
            {l}
          </Link>
        ))}
        <Link href={link({ status: searchParams.status === 'open' ? undefined : 'open' })} className={chip(searchParams.status === 'open')}>
          {TICKET_STATUS_LABELS.open}
        </Link>
        {TICKET_TYPES.map((t) => (
          <Link key={t} href={link({ type: searchParams.type === t ? undefined : t })} className={chip(searchParams.type === t)}>
            {TICKET_TYPE_LABELS[t]}
          </Link>
        ))}
      </nav>
      <TicketList items={items.ok ? items.data : []} empty="Fila zerada" management />
    </main>
  );
}
