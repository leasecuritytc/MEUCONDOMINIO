import 'server-only';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, TENANT_COOKIE, unseal, type Session } from '@/lib/session';

/** Cabeçalhos para a API com a sessão do cookie e o condomínio ativo. Null quando não há sessão. */
export async function apiHeaders(req: NextRequest): Promise<Record<string, string> | null> {
  const session = await unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}`, 'user-agent': req.headers.get('user-agent') ?? '' };
  const tenant = req.cookies.get(TENANT_COOKIE)?.value;
  if (tenant) headers['x-tenant-id'] = tenant;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers['x-forwarded-for'] = fwd;
  return headers;
}
