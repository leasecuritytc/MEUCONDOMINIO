import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SANCTION_LEVEL_LABELS, type CurrentTenantResponse, type TicketListItem, type TicketRespondentView } from '@s3c/contracts';
import { formatDay } from '@/components/tickets/badges';
import { TicketList } from '@/components/tickets/ticket-list';
import { PageHeader } from '@/components/shell/page-header';
import { buttonPrimary } from '@/components/ui/field';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Chamados — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Meus chamados (T4.2) e notificações de sanção para a minha unidade. */
export default async function TicketsPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/chamados');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('ticket.create')) redirect('/inicio');
  const [mine, received] = await Promise.all([apiGet<TicketListItem[]>('/tickets'), apiGet<TicketRespondentView[]>('/tickets/respondent')]);
  const manage = me.data.permissions.includes('ticket.manage');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Chamados" subtitle={me.data.tenant?.legalName} />
      <div className="mb-6 flex flex-wrap gap-3">
        <Link href="/chamados/novo" className={buttonPrimary}>
          Abrir chamado
        </Link>
        {manage && (
          <Link href="/gestao/chamados" className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline underline-offset-2">
            Central de chamados
          </Link>
        )}
      </div>
      {received.ok && received.data.length > 0 && (
        <section aria-labelledby="recebidas" className="mb-8">
          <h2 id="recebidas" className="mb-2 font-semibold">
            Notificações para a sua unidade
          </h2>
          <ul className="space-y-3">
            {received.data.map((r) => (
              <li key={r.ticketId}>
                <Link href={`/chamados/${r.ticketId}`} className="block rounded-xl border border-warning/60 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <p className="font-semibold">
                    <span aria-hidden="true">📩 </span>
                    {SANCTION_LEVEL_LABELS[r.sanction.level]} · {r.category}
                  </p>
                  <p className="text-sm text-ink-muted">{r.sanction.decision ? 'Decidida' : r.canDefend ? `Defesa até ${formatDay(r.sanction.defenseDeadline)}` : 'Prazo de defesa encerrado'}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="meus">
        <h2 id="meus" className="mb-2 font-semibold">
          Meus chamados
        </h2>
        <TicketList items={mine.ok ? mine.data : []} empty="Nenhum chamado aberto. Tudo em ordem!" />
      </section>
    </main>
  );
}
