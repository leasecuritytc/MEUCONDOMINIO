/** Tipos de domínio compartilhados (PRD M01/M02). */
export type UUID = string & { readonly __brand: 'UUID' };
export type ISODate = string & { readonly __brand: 'ISODate' };

export const ROLES = [
  'platform_admin',
  'reseller_admin',
  'org_admin',
  'syndic',
  'sub_syndic',
  'council',
  'manager',
  'concierge',
  'owner',
  'tenant_resident',
  'dependent',
  'service_provider',
] as const;
export type Role = (typeof ROLES)[number];

/** Papéis com MFA obrigatório (PRD M01.1). */
export const MFA_REQUIRED_ROLES: readonly Role[] = [
  'platform_admin',
  'reseller_admin',
  'org_admin',
  'syndic',
  'council',
  'concierge',
];

export type TenantSegment = 'condominium' | 'business';
export type TenantSubtype =
  | 'vertical'
  | 'horizontal'
  | 'mixed'
  | 'commercial'
  | 'allotment'
  | 'restaurant'
  | 'workshop'
  | 'clinic'
  | 'retail'
  | 'office'
  | 'other';
export type TenantStatus = 'provisioning' | 'trial' | 'active' | 'suspended' | 'cancelled';
export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'revoked' | 'expired';

export interface AccessTokenClaims {
  sub: UUID;
  tid: UUID | null;
  roles: Role[];
  units: UUID[];
  acr: 'aal1' | 'aal2';
  sid: UUID;
  exp: number;
}

export function requiresMfa(roles: readonly Role[]): boolean {
  return roles.some((r) => MFA_REQUIRED_ROLES.includes(r));
}
