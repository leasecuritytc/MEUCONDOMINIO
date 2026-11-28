import type { Role } from '@s3c/contracts';

export interface MembershipRow {
  user_id: string;
  tenant_id: string;
  tenant_name: string;
  roles: Role[];
  unit_ids: string[];
}

export interface RequestContext {
  userId: string;
  tenantId: string;
  roles: Role[];
  unitIds: string[];
  acr: 'aal1' | 'aal2';
  sessionId: string | null;
  ip: string;
  userAgent: string;
}

export type TenantSelection =
  | { ok: true; membership: MembershipRow }
  | { ok: false; reason: 'NO_MEMBERSHIP' | 'TENANT_REQUIRED' | 'FORBIDDEN' };

/**
 * Escolhe o tenant ativo da requisição. Regras (PRD M01.1):
 * - sem vínculo ativo: negado;
 * - um único vínculo: entra direto, mesmo sem cabeçalho;
 * - vários vínculos: o cabeçalho X-Tenant-Id é obrigatório e deve ser um dos vínculos.
 */
export function selectTenant(memberships: readonly MembershipRow[], requestedTenantId: string | undefined): TenantSelection {
  if (memberships.length === 0) return { ok: false, reason: 'NO_MEMBERSHIP' };
  if (!requestedTenantId) {
    return memberships.length === 1 ? { ok: true, membership: memberships[0]! } : { ok: false, reason: 'TENANT_REQUIRED' };
  }
  const match = memberships.find((m) => m.tenant_id === requestedTenantId);
  return match ? { ok: true, membership: match } : { ok: false, reason: 'FORBIDDEN' };
}
