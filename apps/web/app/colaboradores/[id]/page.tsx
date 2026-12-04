import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { CurrentTenantResponse, ServiceCompanyView, StaffDetail } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { StaffSheet } from '@/components/staff/staff-sheet';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Colaborador — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function StaffDetailPage({ params, searchParams }: { params: { id: string }; searchParams: { criado?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('staff.read')) redirect('/inicio');
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [staff, companies] = await Promise.all([apiGet<StaffDetail>(`/staff/${params.id}`), apiGet<ServiceCompanyView[]>('/service-companies')]);
  if (!staff.ok) notFound();
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Colaborador" subtitle={me.data.tenant?.legalName} back="/colaboradores" />
      <StaffSheet staff={staff.data} companies={companies.ok ? companies.data : []} canWrite={me.data.permissions.includes('staff.write')} created={searchParams.criado === '1'} />
    </main>
  );
}
