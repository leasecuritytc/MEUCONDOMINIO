import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE, unseal, type Session } from '@/lib/session';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/;

/** Baixa um anexo da ficha (planta, croqui, foto) para o superadmin. A API confere superadmin e MFA. */
export async function GET(req: NextRequest, { params }: { params: { id: string; fileId: string } }) {
  if (!UUID.test(params.id) || !UUID.test(params.fileId)) return NextResponse.json({ code: 'NOT_FOUND', message: 'Não encontrado' }, { status: 404 });
  const session = await unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ code: 'INVALID_CREDENTIALS', message: 'Sessão expirada' }, { status: 401 });
  const res = await fetch(`${env.apiUrl()}/platform/intakes/${params.id}/files/${params.fileId}`, {
    headers: { authorization: `Bearer ${session.accessToken}`, 'user-agent': req.headers.get('user-agent') ?? '' },
    cache: 'no-store',
  });
  if (!res.ok || !res.body) return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const h of ['content-type', 'content-length', 'content-disposition']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  // PDFs e imagens abrem no visualizador do navegador; o tipo real foi conferido no envio (nosniff).
  return new NextResponse(res.body, { status: 200, headers });
}
