import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, NoticeManageItem } from '@s3c/contracts';
import { ManageList } from '@/components/notices/manage-list';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Gestão de avisos — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Gestão de avisos (M03, T3.3 e T3.4): rascunhos, agendados, publicados e arquivados. */
export default async function ManageNoticesPage({ searchParams }: { searchParams: { agendado?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/gestao/avisos');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('notice.publish')) redirect('/avisos');
  const items = await apiGet<NoticeManageItem[]>('/notices/manage');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader title="Gestão de avisos" subtitle={me.data.tenant?.legalName} back="/avisos" />
      <ManageList items={items.ok ? items.data : []} notice={searchParams.agendado ? 'Aviso agendado. Ele entra no mural na data escolhida.' : null} />
    </main>
  );
}
