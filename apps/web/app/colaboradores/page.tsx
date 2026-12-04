import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, ServiceCompanyView, StaffListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { StaffBrowser } from '@/components/staff/staff-browser';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Colaboradores — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Colaboradores e empresas terceirizadas (M02, E2.7/E2.8). */
export default async function StaffPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/colaboradores');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('staff.read')) redirect('/inicio');
  const [staff, companies] = await Promise.all([apiGet<StaffListItem[]>('/staff'), apiGet<ServiceCompanyView[]>('/service-companies?encerradas=1')]);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Colaboradores" subtitle={me.data.tenant?.legalName} />
      <StaffBrowser staff={staff.ok ? staff.data : []} companies={companies.ok ? companies.data : []} canWrite={me.data.permissions.includes('staff.write')} />
    </main>
  );
}
