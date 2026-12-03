import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, MeResponse } from '@s3c/contracts';
import { FieldShell } from '@/components/field/field-shell';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'MEUCONDOMINIO Campo', manifest: '/manifest.webmanifest', appleWebApp: { capable: true, title: 'MEUCONDOMINIO Campo', statusBarStyle: 'default' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0B3D91' };
export const dynamic = 'force-dynamic';

/** App de campo do prestador e do zelador: só quem tem OS atribuídas (maintenance.assigned). */
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao&returnTo=/campo');
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/campo');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('maintenance.assigned')) redirect('/inicio');
  const who = await apiGet<MeResponse>('/me');
  const ownerKey = `${who.ok ? who.data.user.id : 'x'}:${me.data.tenant?.id ?? 'x'}`;
  return <FieldShell ownerKey={ownerKey} tenantName={me.data.tenant?.legalName ?? ''}>{children}</FieldShell>;
}
