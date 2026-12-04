import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { TicketForm } from '@/components/tickets/ticket-form';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Abrir chamado — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function NewTicketPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('ticket.create')) redirect('/inicio');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-4 py-8">
      <PageHeader title="Abrir chamado" subtitle={me.data.tenant?.legalName} back="/chamados" />
      <TicketForm canNeighbor={me.data.units.length > 0} />
    </main>
  );
}
