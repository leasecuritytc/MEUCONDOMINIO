import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE, SESSION_MAX_AGE, cookieOptions, unseal, type Session } from '@/lib/session';
import { ensureFreshSession, silentLoginPath } from '@/lib/session-refresh';

/**
 * Protege as áreas logadas e renova o access token antes de expirar (refresh token rotativo,
 * com renovação única para requisições simultâneas). A autorização de verdade é feita pela API.
 */
export async function middleware(req: NextRequest) {
  const returnTo = req.nextUrl.pathname + req.nextUrl.search;
  const session = await unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    const loginUrl = new URL('/login', env.appUrl());
    loginUrl.searchParams.set('returnTo', req.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  const fresh = await ensureFreshSession(session);
  if (fresh.kind === 'valid') return NextResponse.next();

  if (fresh.kind === 'renewed') {
    const headers = new Headers(req.headers);
    const others = req.cookies
      .getAll()
      .filter((c) => c.name !== SESSION_COOKIE)
      .map((c) => `${c.name}=${c.value}`);
    headers.set('cookie', [...others, `${SESSION_COOKIE}=${fresh.sealed}`].join('; '));
    const res = NextResponse.next({ request: { headers } });
    res.cookies.set(SESSION_COOKIE, fresh.sealed, cookieOptions(SESSION_MAX_AGE));
    return res;
  }

  // Refresh recusado (sessão do Keycloak encerrada ou token reaproveitado): volta pelo Keycloak.
  // Se a sessão SSO ainda existir, o usuário retorna à mesma página sem digitar nada.
  // O condomínio escolhido (TENANT_COOKIE) é mantido: a API confere o vínculo em toda requisição.
  const res = NextResponse.redirect(new URL(silentLoginPath(returnTo, session.acr), env.appUrl()));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

export const config = { matcher: ['/inicio/:path*', '/selecionar-condominio/:path*', '/convites/:path*', '/superadmin/:path*', '/conta/:path*', '/cadastro/:path*', '/colaboradores/:path*', '/minha-unidade/:path*', '/avisos/:path*', '/gestao/:path*', '/chamados/:path*', '/financeiro/:path*', '/minhas-cobrancas/:path*', '/manutencao/:path*', '/manutencoes/:path*', '/assinatura/:path*', '/lgpd/:path*', '/minhas-os/:path*', '/campo/:path*', '/relatorios/:path*', '/condominio/:path*', '/apoio/:path*'] };
