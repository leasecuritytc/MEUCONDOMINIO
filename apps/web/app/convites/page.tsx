import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, InvitationListItem } from '@s3c/contracts';
import { InvitationsManager } from '@/components/admin/invitations-manager';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Convites — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function InvitationsPage() {
  const tenant = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!tenant.ok) {
    if (tenant.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/convites');
    redirect('/inicio');
  }
  if (!tenant.data.permissions.includes('invitation.create')) redirect('/inicio');
  const list = await apiGet<InvitationListItem[]>('/invitations');

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Convites" subtitle={tenant.data.tenant?.legalName} />
      <InvitationsManager roles={tenant.data.roles} initial={list.ok ? list.data : []} />
    </main>
  );
}
