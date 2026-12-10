import { redirect } from 'next/navigation';
import type { MeResponse } from '@s3c/contracts';
import { apiGet, type ApiResult } from '@/lib/api';

/** Páginas do superadmin: carrega os dados e, se faltar acesso ou MFA, leva para o lugar certo. */
export async function platformGet<T>(path: string, returnTo: string): Promise<T> {
  const res: ApiResult<T> = await apiGet<T>(path);
  if (!res.ok) {
    if (res.status === 401) redirect(`/api/auth/login?aal=2&returnTo=${encodeURIComponent(returnTo)}`);
    if (res.error?.code === 'MFA_REQUIRED') redirect(`/api/auth/login?aal=2&returnTo=${encodeURIComponent(returnTo)}`);
    redirect('/selecionar-condominio?trocar=1');
  }
  return res.data;
}

/** Nível de quem abriu o console: superadmin (único) ou admin subordinado com escopos (ADR-0022). */
export async function platformMe(): Promise<MeResponse['user']> {
  const me = await apiGet<MeResponse>('/me');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    redirect('/selecionar-condominio?trocar=1');
  }
  if (!me.data.user.platformLevel) redirect('/selecionar-condominio?trocar=1');
  return me.data.user;
}

/** Páginas que só o superadmin abre (auditoria, admins, dashboard, relatórios). Admin subordinado volta ao console. */
export async function requireSuperadmin(): Promise<void> {
  const u = await platformMe();
  if (u.platformLevel !== 'superadmin') redirect('/superadmin');
}
