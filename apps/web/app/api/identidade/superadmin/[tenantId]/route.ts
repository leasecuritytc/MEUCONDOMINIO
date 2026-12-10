import { NextResponse, type NextRequest } from 'next/server';
import { env, headersFor, UUID } from '../../_shared';

export const dynamic = 'force-dynamic';

/**
 * Gravação da identidade (só superadmin; a API confere de novo). PUT grava; POST restaura o padrão.
 * Escrita exige a mesma origem (proteção extra contra CSRF, como no BFF).
 */
async function forward(req: NextRequest, tenantId: string, method: 'PUT' | 'POST') {
  if (!UUID.test(tenantId)) return NextResponse.json({ code: 'NOT_FOUND', message: 'Não encontrado' }, { status: 404 });
  if (req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const auth = await headersFor(req, false);
  if (!auth) return NextResponse.json({ code: 'INVALID_CREDENTIALS', message: 'Sessão expirada' }, { status: 401 });
  const { headers } = auth;
  headers['content-type'] = 'application/json';
  const path = method === 'PUT' ? `/platform/branding/tenants/${tenantId}` : `/platform/branding/tenants/${tenantId}/reset`;
  const res = await fetch(`${env.apiUrl()}${path}`, { method, headers, body: await req.text(), cache: 'no-store' });
  return auth.finish(new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } }));
}

export function PUT(req: NextRequest, { params }: { params: { tenantId: string } }) {
  return forward(req, params.tenantId, 'PUT');
}

export function POST(req: NextRequest, { params }: { params: { tenantId: string } }) {
  return forward(req, params.tenantId, 'POST');
}
