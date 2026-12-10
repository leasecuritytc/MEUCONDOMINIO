import 'server-only';
import { cookies } from 'next/headers';
import type { TenantBrandingView } from '@s3c/contracts';
import { apiGet, hasSession } from './api';
import { TENANT_COOKIE } from './session';

/**
 * Identidade do condomínio ativo (ADR-0024). Sem sessão, sem condomínio selecionado ou com a identidade
 * padrão, devolve null e as telas seguem com a identidade da SECURITY3C, exatamente como antes.
 */
export async function loadTenantBranding(): Promise<TenantBrandingView | null> {
  if (!cookies().get(TENANT_COOKIE)?.value) return null;
  if (!(await hasSession())) return null;
  const res = await apiGet<TenantBrandingView>('/branding');
  if (!res.ok || res.data.isDefault || res.data.version === 0) return null;
  return res.data;
}
