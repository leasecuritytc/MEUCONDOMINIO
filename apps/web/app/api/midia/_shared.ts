import 'server-only';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, TENANT_COOKIE } from '@/lib/session';
import { routeSession, type RouteSession } from '@/lib/session-refresh';

/**
 * Cabeçalhos para a API com a sessão do cookie (renovada se preciso) e o condomínio ativo.
 * Null quando não há sessão. `finish` grava o cookie renovado na resposta.
 */
export async function apiHeaders(req: NextRequest): Promise<{ headers: Record<string, string>; finish: RouteSession['finish'] } | null> {
  const auth = await routeSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!auth) return null;
  const headers: Record<string, string> = { authorization: `Bearer ${auth.session.accessToken}`, 'user-agent': req.headers.get('user-agent') ?? '' };
  const tenant = req.cookies.get(TENANT_COOKIE)?.value;
  if (tenant) headers['x-tenant-id'] = tenant;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers['x-forwarded-for'] = fwd;
  return { headers, finish: auth.finish };
}
