import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { CurrentTenantResponse, NoticeManageDetail, StructureNode, TenantProfileView } from '@s3c/contracts';
import { NoticeForm } from '@/components/notices/notice-form';
import { PageHeader } from '@/components/shell/page-header';
import { Alert } from '@/components/ui/field';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Editar aviso — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function EditNoticePage({ params, searchParams }: { params: { id: string }; searchParams: { criado?: string; erro?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('notice.publish')) redirect('/avisos');
  const [n, structures, profile] = await Promise.all([
    apiGet<NoticeManageDetail>(`/notices/manage/${params.id}`),
    apiGet<StructureNode[]>('/registry/structures'),
    apiGet<TenantProfileView>('/tenant/profile'),
  ]);
  if (!n.ok) notFound();
  if (n.data.status === 'archived') redirect('/gestao/avisos');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title={n.data.status === 'published' ? 'Editar aviso publicado' : 'Aviso'} subtitle={me.data.tenant?.legalName} back="/gestao/avisos" />
      {searchParams.erro && (
        <div className="mb-4">
          <Alert kind="error">{searchParams.erro.slice(0, 300)}</Alert>
        </div>
      )}
      {searchParams.criado && !searchParams.erro && (
        <div className="mb-4">
          <Alert kind="success">Rascunho criado. Revise e publique ou agende quando quiser.</Alert>
        </div>
      )}
      <NoticeForm notice={n.data} structures={structures.ok ? structures.data : []} structureLabel={profile.ok ? profile.data.labels.structure : 'Bloco'} />
    </main>
  );
}
