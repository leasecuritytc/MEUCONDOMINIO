import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { revoke } from '@/lib/oidc';
import { SESSION_COOKIE, TENANT_COOKIE, unseal, type Session } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Sair: revoga a sessão no Keycloak e apaga os cookies. Só POST da própria origem. */
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const session = await unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) await revoke(session.refreshToken);
  const res = NextResponse.redirect(new URL('/login?saiu=1', env.appUrl()), 303);
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(TENANT_COOKIE);
  return res;
}
