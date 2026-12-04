import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { myWord, type CurrentTenantResponse, HouseholdView, MyProfile, StaffListItem, TenantProfileView, UnitDetail } from '@s3c/contracts';
import { MyUnit } from '@/components/household/my-unit';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Minha unidade — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function MyUnitPage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('own_unit.read')) redirect('/inicio');
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [detail, profile, tenant] = await Promise.all([
    apiGet<{ unit: UnitDetail; household: HouseholdView; staff: StaffListItem[] }>(`/me/units/${params.id}`),
    apiGet<MyProfile>('/me/profile'),
    apiGet<TenantProfileView>('/tenant/profile'),
  ]);
  if (!detail.ok) notFound();
  const unitLabel = tenant.ok ? tenant.data.labels.unit : 'Unidade';
  const u = detail.data.unit;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title={`${myWord(unitLabel)} ${unitLabel.toLowerCase()}`} subtitle={`${[u.structurePath, u.code].filter(Boolean).join(' › ')} · ${me.data.tenant?.legalName ?? ''}`} />
      <MyUnit
        initial={u}
        initialHousehold={detail.data.household}
        initialStaff={detail.data.staff}
        profile={profile.ok ? profile.data : { personId: null, fullName: '', directoryOptIn: false }}
        canWrite={me.data.permissions.includes('own_unit.write')}
        unitLabel={unitLabel}
      />
    </main>
  );
}
