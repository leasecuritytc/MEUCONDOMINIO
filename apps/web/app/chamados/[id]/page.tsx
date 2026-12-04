import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { CurrentTenantResponse, TicketDetailResponse } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { TicketDetail } from '@/components/tickets/ticket-detail';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Chamado — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Detalhe do chamado (T4.3 e T4.5). O servidor devolve a projeção do papel de quem abre. */
export default async function TicketPage({ params, searchParams }: { params: { id: string }; searchParams: { novo?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('ticket.create')) redirect('/inicio');
  const t = await apiGet<TicketDetailResponse>(`/tickets/${params.id}`);
  if (!t.ok) {
    if (t.status === 404 || t.status === 400) notFound();
    redirect('/chamados');
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Chamado" subtitle={me.data.tenant?.legalName} back={t.data.role === 'management' ? '/gestao/chamados' : '/chamados'} />
      <TicketDetail data={t.data} created={searchParams.novo ?? null} />
    </main>
  );
}
