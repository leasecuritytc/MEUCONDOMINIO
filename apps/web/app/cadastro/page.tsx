import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { hasResidents, type CurrentTenantResponse, type StructureNode, type TenantProfileView, type UnitListItem } from '@s3c/contracts';
import { RegistryBrowser } from '@/components/registry/registry-browser';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Cadastro — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Cadastro do condomínio (M02): estrutura e unidades. */
export default async function RegistryPage({ searchParams }: { searchParams: { filtro?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/cadastro');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('people.read')) redirect('/inicio');
  const [structures, units, profile] = await Promise.all([
    apiGet<StructureNode[]>('/registry/structures'),
    apiGet<UnitListItem[]>('/registry/units'),
    apiGet<TenantProfileView>('/tenant/profile'),
  ]);
  const labels = profile.ok ? profile.data.labels : { structure: 'Bloco', unit: 'Unidade' };
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Cadastro" subtitle={me.data.tenant?.legalName} />
      <RegistryBrowser
        structures={structures.ok ? structures.data : []}
        initialUnits={units.ok ? units.data : []}
        canWrite={me.data.permissions.includes('structure.write')}
        labels={labels}
        residents={profile.ok ? hasResidents(profile.data.segment) : true}
        onlyWithoutPayer={searchParams.filtro === 'sem-responsavel'}
        canUpdateProfile={me.data.permissions.includes('tenant.update')}
      />
    </main>
  );
}
