import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { refresh } from '@/lib/oidc';
import { SESSION_COOKIE, SESSION_MAX_AGE, TENANT_COOKIE, cookieOptions, seal, unseal, type Session } from '@/lib/session';

/**
 * Protege as áreas logadas e renova o access token antes de expirar (refresh token rotativo).
 * A autorização de verdade é feita pela API em toda requisição.
 */
export async function middleware(req: NextRequest) {
  const loginUrl = new URL('/login', env.appUrl());
  loginUrl.searchParams.set('returnTo', req.nextUrl.pathname);

  const session = await unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.redirect(loginUrl);

  if (session.expiresAt - 30 > Math.floor(Date.now() / 1000)) return NextResponse.next();

  try {
    const renewed = await refresh(session.refreshToken);
    // Mantém o nível aal2 obtido no login: o refresh do Keycloak preserva o acr da sessão.
    const sealed = await seal(renewed, SESSION_MAX_AGE);
    const headers = new Headers(req.headers);
    const others = req.cookies
      .getAll()
      .filter((c) => c.name !== SESSION_COOKIE)
      .map((c) => `${c.name}=${c.value}`);
    headers.set('cookie', [...others, `${SESSION_COOKIE}=${sealed}`].join('; '));
    const res = NextResponse.next({ request: { headers } });
    res.cookies.set(SESSION_COOKIE, sealed, cookieOptions(SESSION_MAX_AGE));
    return res;
  } catch {
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete(SESSION_COOKIE);
    res.cookies.delete(TENANT_COOKIE);
    return res;
  }
}

export const config = { matcher: ['/inicio/:path*', '/selecionar-condominio/:path*', '/convites/:path*', '/superadmin/:path*', '/conta/:path*', '/cadastro/:path*', '/colaboradores/:path*', '/minha-unidade/:path*', '/avisos/:path*', '/gestao/:path*', '/chamados/:path*', '/financeiro/:path*', '/minhas-cobrancas/:path*', '/manutencao/:path*', '/manutencoes/:path*', '/assinatura/:path*', '/lgpd/:path*', '/minhas-os/:path*', '/campo/:path*', '/relatorios/:path*', '/condominio/:path*', '/apoio/:path*'] };
