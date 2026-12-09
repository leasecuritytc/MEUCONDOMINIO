import { can, requiresMfa, type AuthLevel, type Permission, type Role } from '@s3c/contracts';

export interface MembershipRow {
  user_id: string;
  tenant_id: string;
  tenant_name: string;
  roles: Role[];
  unit_ids: string[];
  is_platform_admin: boolean;
}

export interface RequestContext {
  userId: string;
  tenantId: string;
  roles: Role[];
  unitIds: string[];
  isPlatformAdmin: boolean;
  acr: AuthLevel;
  sessionId: string | null;
  ip: string;
  userAgent: string;
  /** Visão de apoio: id do superadmin que está vendo o sistema como `userId` (somente leitura). */
  supportBy?: string;
  /** Identificador do usuário no provedor de login (claim sub). */
  subject?: string;
}

/** Identidade autenticada sem condomínio selecionado (rotas @NoTenant, ex.: GET /me). */
export interface IdentityContext {
  subject: string;
  acr: AuthLevel;
  sessionId: string | null;
  ip: string;
  userAgent: string;
  /** Momento (epoch, s) da última autenticação completa (claim auth_time). */
  authTime?: number;
  /** Preenchido nas rotas @PlatformAdmin (administrador conferido + MFA). */
  platformUserId?: string;
  /** 'superadmin' (único) ou 'admin' subordinado com escopo. */
  platformLevel?: 'superadmin' | 'admin';
}

/** Step-up: a autenticação com segundo fator precisa ser recente (padrão: 5 minutos). */
export const STEP_UP_MAX_AGE_S = 300;
export function isFreshAuth(authTime: number | undefined, nowS = Math.floor(Date.now() / 1000), maxAge = STEP_UP_MAX_AGE_S): boolean {
  return typeof authTime === 'number' && Number.isFinite(authTime) && authTime <= nowS + 60 && nowS - authTime <= maxAge;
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

export type AccessDecision =
  | { ok: true; membership: MembershipRow }
  | { ok: false; status: 403; code: 'NO_MEMBERSHIP' | 'TENANT_REQUIRED' | 'FORBIDDEN' | 'MFA_REQUIRED' };

/**
 * Decisão completa de acesso a uma rota de condomínio:
 * 1. condomínio válido para o usuário;
 * 2. MFA (aal2) quando algum papel no condomínio exige (E1.2);
 * 3. permissão da rota, se declarada (E1.7).
 */
export function decideAccess(input: {
  memberships: readonly MembershipRow[];
  requestedTenantId: string | undefined;
  acr: AuthLevel;
  permission?: Permission;
}): AccessDecision {
  const sel = selectTenant(input.memberships, input.requestedTenantId);
  if (!sel.ok) return { ok: false, status: 403, code: sel.reason };
  const { roles } = sel.membership;
  if (requiresMfa(roles) && input.acr !== 'aal2') return { ok: false, status: 403, code: 'MFA_REQUIRED' };
  if (input.permission && !can(roles, input.permission)) return { ok: false, status: 403, code: 'FORBIDDEN' };
  return { ok: true, membership: sel.membership };
}

export function acrFromClaim(acr: unknown): AuthLevel {
  return acr === 'aal2' ? 'aal2' : 'aal1';
}
