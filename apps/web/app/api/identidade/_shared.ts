import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE, TENANT_COOKIE } from '@/lib/session';
import { routeSession, type RouteSession } from '@/lib/session-refresh';

/** Cabeçalhos para a API com o token da sessão, renovado se preciso (e o condomínio ativo, quando houver). */
export async function headersFor(req: NextRequest, withTenant: boolean): Promise<{ headers: Record<string, string>; finish: RouteSession['finish'] } | null> {
  const auth = await routeSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!auth) return null;
  const h: Record<string, string> = { authorization: `Bearer ${auth.session.accessToken}`, 'user-agent': req.headers.get('user-agent') ?? '' };
  const tenant = req.cookies.get(TENANT_COOKIE)?.value;
  if (withTenant && tenant) h['x-tenant-id'] = tenant;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) h['x-forwarded-for'] = fwd;
  return { headers: h, finish: auth.finish };
}

/** Repassa o logo com os mesmos cabeçalhos de segurança da API (SVG nunca executa nada). */
export async function proxyLogo(req: NextRequest, path: string, withTenant: boolean): Promise<NextResponse> {
  const auth = await headersFor(req, withTenant);
  if (!auth) return new NextResponse(null, { status: 401 });
  const res = await fetch(`${env.apiUrl()}${path}`, { headers: auth.headers, cache: 'no-store' });
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'cache-control', 'etag']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('x-content-type-options', 'nosniff');
  out.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  return auth.finish(new NextResponse(res.ok ? res.body : null, { status: res.status, headers: out }));
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export { env };
