import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { hasResidents, type CurrentTenantResponse, type RegistryDashboard, type TenantProfileView } from '@s3c/contracts';
import { RegistryDashboardView } from '@/components/household/dashboard';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Painel de cadastro — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('people.read')) redirect('/inicio');
  const [dash, profile] = await Promise.all([apiGet<RegistryDashboard>('/registry/dashboard'), apiGet<TenantProfileView>('/tenant/profile')]);
  if (!dash.ok || !profile.ok) redirect('/cadastro');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Painel de cadastro" subtitle={me.data.tenant?.legalName} back="/cadastro" />
      <RegistryDashboardView data={dash.data} labels={profile.data.labels} hasResidents={hasResidents(profile.data.segment)} canWrite={me.data.permissions.includes('people.write')} />
    </main>
  );
}
