import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { UserSession } from '@s3c/contracts';
import { SessionsList } from '@/components/account/sessions-list';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Sessões — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Sessões e dispositivos (E1.6). */
export default async function SessionsPage() {
  const res = await apiGet<UserSession[]>('/me/sessions');
  if (!res.ok && res.status === 401) redirect('/login?erro=sessao');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-4 py-8">
      <PageHeader title="Sessões e dispositivos" subtitle="Onde sua conta está conectada agora" />
      {res.ok ? <SessionsList initial={res.data} /> : <p role="alert" className="text-sm text-danger">{res.error?.message ?? 'Não foi possível carregar as sessões.'}</p>}
    </main>
  );
}
