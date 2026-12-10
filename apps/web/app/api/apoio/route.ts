import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE, SESSION_MAX_AGE, TENANT_COOKIE, VIEW_AS_COOKIE, cookieOptions, parseViewAs } from '@/lib/session';
import { routeSession } from '@/lib/session-refresh';

export const dynamic = 'force-dynamic';

/**
 * Visão de apoio do superadmin (somente leitura). POST com userId entra; POST com sair=1 sai.
 * A API confere que quem chama é o superadmin e grava início e fim na auditoria.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const auth = await routeSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!auth) return NextResponse.redirect(new URL('/login', env.appUrl()), 303);
  const tenant = req.cookies.get(TENANT_COOKIE)?.value;
  if (!tenant) return NextResponse.redirect(new URL('/selecionar-condominio', env.appUrl()), 303);
  const headers = { authorization: `Bearer ${auth.session.accessToken}`, 'x-tenant-id': tenant, 'content-type': 'application/json' };
  const form = await req.formData();

  if (form.get('sair')) {
    const current = parseViewAs(req.cookies.get(VIEW_AS_COOKIE)?.value);
    if (current) await fetch(`${env.apiUrl()}/support/end`, { method: 'POST', headers, body: JSON.stringify({ userId: current.id }), cache: 'no-store' }).catch(() => null);
    const res = NextResponse.redirect(new URL('/apoio', env.appUrl()), 303);
    res.cookies.delete(VIEW_AS_COOKIE);
    return auth.finish(res);
  }

  const r = await fetch(`${env.apiUrl()}/support/start`, { method: 'POST', headers, body: JSON.stringify({ userId: String(form.get('userId') ?? '') }), cache: 'no-store' });
  if (!r.ok) return auth.finish(NextResponse.redirect(new URL('/apoio?erro=1', env.appUrl()), 303));
  const t = (await r.json()) as { id: string; displayName: string; roles: string[] };
  const res = NextResponse.redirect(new URL('/inicio', env.appUrl()), 303);
  res.cookies.set(VIEW_AS_COOKIE, encodeURIComponent(JSON.stringify({ id: t.id, name: t.displayName, roles: t.roles })), cookieOptions(SESSION_MAX_AGE));
  return auth.finish(res);
}
