import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { exchangeCode } from '@/lib/oidc';
import { OIDC_TXN_COOKIE, SESSION_COOKIE, SESSION_MAX_AGE, cookieOptions, seal, unseal, type OidcTransaction } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Retorno do Keycloak: confere state, troca o código (PKCE), valida o id_token e grava a sessão. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const fail = (erro: string) => {
    const res = NextResponse.redirect(new URL(`/login?erro=${erro}`, env.appUrl()));
    res.cookies.delete({ name: OIDC_TXN_COOKIE, path: '/api/auth' });
    return res;
  };

  const txn = await unseal<OidcTransaction>(req.cookies.get(OIDC_TXN_COOKIE)?.value);
  if (q.get('error')) return fail(q.get('error') === 'access_denied' ? 'cancelado' : 'idp');
  const code = q.get('code');
  if (!txn || !code || q.get('state') !== txn.state) return fail('sessao');

  try {
    const session = await exchangeCode(code, txn.verifier, txn.nonce);
    const res = NextResponse.redirect(new URL(txn.returnTo, env.appUrl()));
    res.cookies.delete({ name: OIDC_TXN_COOKIE, path: '/api/auth' });
    res.cookies.set(SESSION_COOKIE, await seal(session, SESSION_MAX_AGE), cookieOptions(SESSION_MAX_AGE));
    return res;
  } catch {
    return fail('idp');
  }
}
