import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { STAFF_SCOPES, type CurrentTenantResponse, type ServiceCompanyView, type StaffScope, type UnitListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { StaffForm } from '@/components/staff/staff-form';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Novo colaborador — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function NewStaffPage({ searchParams }: { searchParams: { escopo?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('staff.write')) redirect('/colaboradores');
  const [companies, units] = await Promise.all([apiGet<ServiceCompanyView[]>('/service-companies'), apiGet<UnitListItem[]>('/registry/units')]);
  const scope = STAFF_SCOPES.includes(searchParams.escopo as StaffScope) ? (searchParams.escopo as StaffScope) : 'tenant_staff';
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Novo colaborador" subtitle={me.data.tenant?.legalName} back="/colaboradores" />
      <StaffForm companies={companies.ok ? companies.data : []} units={units.ok ? units.data : []} defaultScope={scope} />
    </main>
  );
}
