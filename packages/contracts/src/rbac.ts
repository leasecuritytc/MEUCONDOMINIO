import type { Role } from './domain.js';

/**
 * RBAC do M01 (E1.7). Permissões são verbos de negócio; papéis agregam permissões.
 * A API e o web usam a mesma tabela. O superadmin (platform_admin) tem todas.
 * "audit.read" é exclusiva do superadmin (diretriz do proprietário).
 * "report.request" só SOLICITA relatório/documentação; gerar e ler é exclusivo do superadmin (ADR-0022).
 */
export const PERMISSIONS = [
  'tenant.read',
  'tenant.update',
  'structure.read',
  'structure.write',
  'people.read',
  'people.write',
  'staff.read',
  'staff.write',
  'invitation.create',
  'notice.read',
  'notice.publish',
  'ticket.create',
  'ticket.manage',
  'finance.read_own',
  'finance.manage',
  'maintenance.manage',
  'maintenance.assigned',
  'subscription.read',
  'subscription.accept',
  'lgpd.request',
  'lgpd.manage',
  'report.request',
  'own_unit.read',
  'own_unit.write',
  'platform.tenants.manage',
  /** Fotos e vídeos do condomínio (white-label): só o superadmin envia, edita e arquiva. */
  'media.manage',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Titulares (proprietário e inquilino) leem e editam a própria unidade; dependentes só leem. */
const RESIDENT: readonly Permission[] = ['lgpd.request', 'tenant.read', 'notice.read', 'ticket.create', 'finance.read_own', 'own_unit.read', 'own_unit.write'];
const MANAGEMENT: readonly Permission[] = [
  'lgpd.request',
  'tenant.read',
  'tenant.update',
  'structure.read',
  'structure.write',
  'people.read',
  'people.write',
  'staff.read',
  'staff.write',
  'invitation.create',
  'notice.read',
  'notice.publish',
  'ticket.create',
  'ticket.manage',
  'finance.read_own',
  'finance.manage',
  'maintenance.manage',
];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  platform_admin: PERMISSIONS,
  reseller_admin: MANAGEMENT.filter((p) => p !== 'finance.manage'),
  org_admin: [...MANAGEMENT, 'subscription.read', 'subscription.accept', 'lgpd.manage', 'report.request'],
  syndic: [...MANAGEMENT, 'subscription.read', 'subscription.accept', 'lgpd.manage', 'report.request'],
  sub_syndic: MANAGEMENT.filter((p) => p !== 'finance.manage' && p !== 'tenant.update'),
  council: ['lgpd.request', 'tenant.read', 'structure.read', 'people.read', 'staff.read', 'notice.read', 'ticket.create', 'finance.read_own'],
  manager: MANAGEMENT.filter((p) => p !== 'tenant.update' && p !== 'finance.manage'),
  concierge: ['lgpd.request', 'tenant.read', 'structure.read', 'people.read', 'staff.read', 'notice.read', 'ticket.create', 'ticket.manage', 'maintenance.assigned'],
  owner: RESIDENT,
  tenant_resident: RESIDENT,
  dependent: ['lgpd.request', 'tenant.read', 'notice.read', 'ticket.create', 'own_unit.read'],
  service_provider: ['tenant.read', 'maintenance.assigned'],
};

export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => ROLE_PERMISSIONS[r]?.includes(permission));
}

export function permissionsOf(roles: readonly Role[]): Permission[] {
  return PERMISSIONS.filter((p) => can(roles, p));
}

/** Nível de garantia da autenticação (acr do Keycloak): aal1 = senha, aal2 = senha + TOTP. */
export type AuthLevel = 'aal1' | 'aal2';
