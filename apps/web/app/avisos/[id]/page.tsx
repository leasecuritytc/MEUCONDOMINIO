import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { CurrentTenantResponse, NoticeDetail } from '@s3c/contracts';
import { NoticeView } from '@/components/notices/notice-view';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Aviso — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Aviso aberto (M03, T3.2): abrir marca como lido; "Li e estou ciente" registra a ciência. */
export default async function NoticePage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('notice.read')) redirect('/inicio');
  const n = await apiGet<NoticeDetail>(`/notices/${params.id}`);
  if (!n.ok) {
    if (n.status === 404 || n.status === 400) notFound();
    redirect('/avisos');
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Aviso" subtitle={me.data.tenant?.legalName} back="/avisos" />
      <NoticeView notice={n.data} />
    </main>
  );
}
