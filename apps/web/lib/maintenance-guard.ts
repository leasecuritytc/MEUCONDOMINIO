import { redirect } from 'next/navigation';
import type { CurrentTenantResponse } from '@s3c/contracts';
import { apiGet } from '@/lib/api';

/** Páginas de gestão da manutenção: exige maintenance.manage (e MFA, quando o papel pede). */
export async function requireMaintenance(returnTo: string): Promise<CurrentTenantResponse> {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    if (me.error?.code === 'MFA_REQUIRED') redirect(`/api/auth/login?aal=2&returnTo=${encodeURIComponent(returnTo)}`);
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('maintenance.manage')) redirect('/manutencoes');
  return me.data;
}
