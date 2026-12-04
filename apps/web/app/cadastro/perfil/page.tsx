import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, TenantProfileView } from '@s3c/contracts';
import { ProfileForm } from '@/components/household/profile-form';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Perfil do condomínio — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('tenant.read')) redirect('/inicio');
  const profile = await apiGet<TenantProfileView>('/tenant/profile');
  if (!profile.ok) redirect('/cadastro');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Perfil e nomenclatura" subtitle={me.data.tenant?.legalName} back="/cadastro" />
      <ProfileForm profile={profile.data} canEdit={me.data.permissions.includes('tenant.update')} />
    </main>
  );
}
