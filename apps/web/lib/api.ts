import 'server-only';
import { cookies } from 'next/headers';
import type { ApiError } from '@s3c/contracts';
import { env } from './env';
import { SESSION_COOKIE, TENANT_COOKIE, VIEW_AS_COOKIE, parseViewAs, unseal, type Session } from './session';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: ApiError | null };

/** Chamada à API a partir do servidor web, com o token da sessão e o condomínio selecionado. */
export async function apiGet<T>(path: string, opts: { viewAs?: boolean } = {}): Promise<ApiResult<T>> {
  const jar = cookies();
  const session = await unseal<Session>(jar.get(SESSION_COOKIE)?.value);
  if (!session) return { ok: false, status: 401, error: null };
  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  const tenant = jar.get(TENANT_COOKIE)?.value;
  if (tenant) headers['x-tenant-id'] = tenant;
  const viewAs = opts.viewAs === false ? null : parseViewAs(jar.get(VIEW_AS_COOKIE)?.value);
  if (viewAs) headers['x-view-as'] = viewAs.id;
  const res = await fetch(`${env.apiUrl()}${path}`, { headers, cache: 'no-store' });
  if (res.ok) return { ok: true, data: (await res.json()) as T };
  const error = (await res.json().catch(() => null)) as ApiError | null;
  return { ok: false, status: res.status, error };
}

/** Chamada pública (sem sessão), ex.: prévia do convite. */
export async function apiPublicGet<T>(path: string): Promise<ApiResult<T>> {
  const res = await fetch(`${env.apiUrl()}${path}`, { cache: 'no-store' });
  if (res.ok) return { ok: true, data: (await res.json()) as T };
  return { ok: false, status: res.status, error: (await res.json().catch(() => null)) as ApiError | null };
}

/** Há sessão válida no cookie? (Sem chamar a API.) */
export async function hasSession(): Promise<boolean> {
  return Boolean(await unseal<Session>(cookies().get(SESSION_COOKIE)?.value));
}
