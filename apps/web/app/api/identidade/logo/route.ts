import type { NextRequest } from 'next/server';
import { proxyLogo } from '../_shared';

export const dynamic = 'force-dynamic';

/** Logo do condomínio ativo (todos do condomínio veem). */
export function GET(req: NextRequest) {
  return proxyLogo(req, '/branding/logo', true);
}
