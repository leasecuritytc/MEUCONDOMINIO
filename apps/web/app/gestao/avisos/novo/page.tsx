import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, StructureNode, TenantProfileView } from '@s3c/contracts';
import { NoticeForm } from '@/components/notices/notice-form';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Novo aviso — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function NewNoticePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('notice.publish')) redirect('/avisos');
  const [structures, profile] = await Promise.all([apiGet<StructureNode[]>('/registry/structures'), apiGet<TenantProfileView>('/tenant/profile')]);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Novo aviso" subtitle={me.data.tenant?.legalName} back="/gestao/avisos" />
      <NoticeForm structures={structures.ok ? structures.data : []} structureLabel={profile.ok ? profile.data.labels.structure : 'Bloco'} />
    </main>
  );
}
