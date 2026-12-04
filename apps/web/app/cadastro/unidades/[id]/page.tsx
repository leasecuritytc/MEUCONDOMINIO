import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { hasResidents, type CurrentTenantResponse, type HouseholdView, type StructureNode, type TenantProfileView, type UnitDetail } from '@s3c/contracts';
import { UnitSheet } from '@/components/registry/unit-sheet';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Unidade — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function UnitPage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) redirect('/inicio');
  const [unit, structures, profile, household] = await Promise.all([
    apiGet<UnitDetail>(`/registry/units/${params.id}?historico=1`),
    apiGet<StructureNode[]>('/registry/structures'),
    apiGet<TenantProfileView>('/tenant/profile'),
    apiGet<HouseholdView>(`/registry/units/${params.id}/household`),
  ]);
  if (!unit.ok) {
    if (unit.status === 403) redirect('/inicio');
    notFound();
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title={`${profile.ok ? profile.data.labels.unit : 'Unidade'} ${unit.data.code}`} subtitle={unit.data.structurePath || me.data.tenant?.legalName} back="/cadastro" />
      <UnitSheet
        initial={unit.data}
        structures={structures.ok ? structures.data : []}
        canWriteUnit={me.data.permissions.includes('structure.write')}
        canWritePeople={me.data.permissions.includes('people.write')}
        household={household.ok && (!profile.ok || hasResidents(profile.data.segment)) ? household.data : null}
      />
    </main>
  );
}
