import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { apiHeaders } from './_shared';

export const dynamic = 'force-dynamic';

/**
 * Envio de foto ou vídeo: repassa o corpo em fluxo para a API, sem guardar no servidor web.
 * Mesma origem obrigatória (CSRF). A API confere permissão (só superadmin), tipo real, limite e cota.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const auth = await apiHeaders(req);
  if (!auth) return NextResponse.json({ code: 'INVALID_CREDENTIALS', message: 'Sessão expirada' }, { status: 401 });
  const { headers, finish } = auth;
  const meta = req.headers.get('x-media-meta');
  if (!meta || meta.length > 2000) return NextResponse.json({ code: 'VALIDATION', message: 'Informe título, descrição e área' }, { status: 400 });
  headers['x-media-meta'] = meta;
  // Tipo neutro: a API descobre o tipo pelos bytes e nenhum leitor de corpo da API consome o fluxo.
  headers['content-type'] = 'application/vnd.s3c.media';
  const len = req.headers.get('content-length');
  if (len) headers['content-length'] = len;
  const res = await fetch(`${env.apiUrl()}/media`, {
    method: 'POST',
    headers,
    body: req.body,
    cache: 'no-store',
    // @ts-expect-error: corpo em fluxo no fetch do Node exige duplex "half" (ainda fora dos tipos do DOM)
    duplex: 'half',
  });
  return finish(new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } }));
}
