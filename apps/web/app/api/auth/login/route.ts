import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { loginStartSchema, toLoginHint } from '@s3c/contracts';
import { authorizationUrl, pkceChallenge, randomToken } from '@/lib/oidc';
import { OIDC_TXN_COOKIE, cookieOptions, safeReturnTo, seal, type OidcTransaction } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Inicia o login OIDC (E1.1). Parâmetros opcionais:
 * - identifier: e-mail ou CPF digitado na nossa tela (vira login_hint). Só por POST,
 *   para o CPF não aparecer em URL nem em log de acesso;
 * - aal=2: exige o segundo fator (step-up do MFA, E1.2);
 * - fresh=1: reautentica agora (senha + segundo fator) para operação sensível, como repasse de dinheiro;
 * - returnTo: caminho interno para voltar depois do login.
 */
async function start(req: NextRequest, q: { get(name: string): string | null }, status: 302 | 303) {
  const identifier = q.get('identifier');
  let loginHint: string | undefined;
  if (identifier) {
    const parsed = loginStartSchema.safeParse({ identifier });
    if (!parsed.success) return NextResponse.redirect(new URL('/login?erro=identificador', env.appUrl()), 303);
    loginHint = toLoginHint(parsed.data.identifier);
  }

  const txn: OidcTransaction = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(48),
    returnTo: safeReturnTo(q.get('returnTo'), '/selecionar-condominio'),
  };
  const url = authorizationUrl({
    state: txn.state,
    nonce: txn.nonce,
    challenge: await pkceChallenge(txn.verifier),
    loginHint,
    aal2: q.get('aal') === '2' || q.get('fresh') === '1',
    fresh: q.get('fresh') === '1',
  });
  const res = NextResponse.redirect(url, status);
  res.cookies.set(OIDC_TXN_COOKIE, await seal(txn, 600), cookieOptions(600, '/api/auth'));
  return res;
}

export async function GET(req: NextRequest) {
  const q = new URLSearchParams(req.nextUrl.searchParams);
  q.delete('identifier');
  return start(req, q, 302);
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  return start(req, { get: (n) => (typeof form.get(n) === 'string' ? (form.get(n) as string) : null) }, 303);
}
