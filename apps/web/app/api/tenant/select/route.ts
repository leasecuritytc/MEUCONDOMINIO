import { NextResponse, type NextRequest } from 'next/server';
import { tenantSelectSchema, type MeResponse } from '@s3c/contracts';
import { env } from '@/lib/env';
import { SESSION_COOKIE, SESSION_MAX_AGE, TENANT_COOKIE, VIEW_AS_COOKIE, cookieOptions } from '@/lib/session';
import { routeSession } from '@/lib/session-refresh';

export const dynamic = 'force-dynamic';

/**
 * Seleciona o condomínio ativo (E1.4). Confere na API que o condomínio é mesmo do usuário
 * antes de gravar o cookie; a API confere de novo em toda requisição (X-Tenant-Id).
 */
async function select(req: NextRequest, rawTenantId: unknown) {
  const parsed = tenantSelectSchema.safeParse({ tenantId: rawTenantId });
  if (!parsed.success) return NextResponse.redirect(new URL('/selecionar-condominio', env.appUrl()), 303);
  const auth = await routeSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!auth) return NextResponse.redirect(new URL('/login', env.appUrl()), 303);

  const me = await fetch(`${env.apiUrl()}/me`, { headers: { authorization: `Bearer ${auth.session.accessToken}` }, cache: 'no-store' });
  if (!me.ok) return auth.finish(NextResponse.redirect(new URL('/selecionar-condominio', env.appUrl()), 303));
  const body = (await me.json()) as MeResponse;
  if (!body.memberships.some((m) => m.tenantId === parsed.data.tenantId)) {
    return auth.finish(NextResponse.redirect(new URL('/selecionar-condominio', env.appUrl()), 303));
  }
  const res = NextResponse.redirect(new URL('/inicio', env.appUrl()), 303);
  res.cookies.set(TENANT_COOKIE, parsed.data.tenantId, cookieOptions(SESSION_MAX_AGE));
  res.cookies.delete(VIEW_AS_COOKIE);
  return auth.finish(res);
}

export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const form = await req.formData();
  return select(req, form.get('tenantId'));
}

/** Entrada automática quando o usuário tem um único condomínio. */
export async function GET(req: NextRequest) {
  return select(req, req.nextUrl.searchParams.get('tenantId'));
}
