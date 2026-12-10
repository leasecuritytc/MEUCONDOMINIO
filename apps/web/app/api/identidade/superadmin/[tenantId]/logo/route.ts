import { NextResponse, type NextRequest } from 'next/server';
import { proxyLogo, UUID } from '../../../_shared';

export const dynamic = 'force-dynamic';

/** Logo salvo de um condomínio, para a pré-visualização do painel do superadmin. */
export function GET(req: NextRequest, { params }: { params: { tenantId: string } }) {
  if (!UUID.test(params.tenantId)) return new NextResponse(null, { status: 404 });
  return proxyLogo(req, `/platform/branding/tenants/${params.tenantId}/logo`, false);
}
