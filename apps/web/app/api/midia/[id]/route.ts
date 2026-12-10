import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { apiHeaders } from '../_shared';

export const dynamic = 'force-dynamic';

/** Foto ou vídeo do condomínio, em fluxo e com Range (o vídeo avança sem baixar tudo). Exige sessão. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) return new NextResponse(null, { status: 404 });
  const auth = await apiHeaders(req);
  if (!auth) return new NextResponse(null, { status: 401 });
  const { headers, finish } = auth;
  const range = req.headers.get('range');
  if (range) headers.range = range;
  const res = await fetch(`${env.apiUrl()}/media/${params.id}/file`, { headers, cache: 'no-store' });
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('x-content-type-options', 'nosniff');
  out.set('content-security-policy', "default-src 'none'; sandbox");
  return finish(new NextResponse(res.ok ? res.body : null, { status: res.status, headers: out }));
}
