import { redirect } from 'next/navigation';
import { apiGet, type ApiResult } from '@/lib/api';

/** Páginas do superadmin: carrega os dados e, se faltar acesso ou MFA, leva para o lugar certo. */
export async function platformGet<T>(path: string, returnTo: string): Promise<T> {
  const res: ApiResult<T> = await apiGet<T>(path);
  if (!res.ok) {
    if (res.status === 401) redirect('/login?erro=sessao');
    if (res.error?.code === 'MFA_REQUIRED') redirect(`/api/auth/login?aal=2&returnTo=${encodeURIComponent(returnTo)}`);
    redirect('/selecionar-condominio?trocar=1');
  }
  return res.data;
}
