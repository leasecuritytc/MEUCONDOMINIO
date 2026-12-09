import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * Proxy do cadastro público do morador (sem sessão). O token chega no cabeçalho x-resident-token e segue
 * no mesmo cabeçalho para a API; nunca vai para a URL da API nem para logs de acesso. Exige a mesma origem.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const token = req.headers.get('x-resident-token') ?? '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return NextResponse.json({ code: 'INTAKE_INVALID', message: 'Link inválido' }, { status: 404 });
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > 64 * 1024) return NextResponse.json({ code: 'VALIDATION', message: 'Cadastro grande demais' }, { status: 413 });
  const headers: Record<string, string> = { 'x-resident-token': token, 'content-type': 'application/json', 'user-agent': req.headers.get('user-agent') ?? '' };
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers['x-forwarded-for'] = fwd;
  const res = await fetch(`${env.apiUrl()}/public/resident-signup`, { method: 'POST', headers, body: await req.text(), cache: 'no-store' });
  return new NextResponse(await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' },
  });
}
