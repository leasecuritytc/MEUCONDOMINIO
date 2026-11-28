import { z } from 'zod';
import { ROLES, type Role } from './domain.js';
import { EMAIL_RE } from './validators.js';

/** Convites (E1.3) e primeiro acesso. */

export const INVITE_TTL_HOURS = 72;
export const TERMS_VERSION = '1.0.0';
export const PRIVACY_VERSION = '1.0.0';

/** Papéis que podem ser convidados num condomínio (platform_admin nunca é convidado). */
export const INVITABLE_ROLES = ROLES.filter((r) => r !== 'platform_admin');
export type InvitableRole = Exclude<Role, 'platform_admin'>;

const GOVERNANCE: readonly Role[] = ['syndic', 'sub_syndic', 'council', 'manager', 'concierge', 'org_admin', 'reseller_admin'];

/**
 * Quem convida quem (PRD M01/M02):
 * - superadmin: qualquer papel de condomínio;
 * - síndico e administradora: qualquer papel, exceto revendedor;
 * - subsíndico e gerente predial: moradores, dependentes, prestadores e portaria;
 * - demais: ninguém.
 */
export function canInviteRole(inviterRoles: readonly Role[], role: Role): boolean {
  if (role === 'platform_admin') return false;
  if (inviterRoles.includes('platform_admin')) return true;
  if (inviterRoles.some((r) => r === 'syndic' || r === 'org_admin')) return role !== 'reseller_admin';
  if (inviterRoles.some((r) => r === 'sub_syndic' || r === 'manager')) return !GOVERNANCE.includes(role) || role === 'concierge';
  return false;
}

export const createInvitationRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(EMAIL_RE, 'Informe um e-mail válido'),
  role: z.enum(INVITABLE_ROLES as unknown as [InvitableRole, ...InvitableRole[]], { error: 'Escolha o papel' }),
  unitId: z.uuid().optional(),
});
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

export interface CreateInvitationResponse {
  id: string;
  acceptUrl: string;
  expiresAt: string;
}

export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export interface InvitationListItem {
  id: string;
  email: string;
  role: Role;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationPreview {
  tenantName: string;
  role: Role;
  emailMasked: string;
  expiresAt: string;
  /** Já existe conta com este e-mail: basta entrar e aceitar, sem criar senha. */
  existingAccount: boolean;
  mfaRequired: boolean;
  termsVersion: string;
  privacyVersion: string;
}

export const acceptExistingInvitationSchema = z.object({
  token: z.string().min(20),
  acceptTerms: z.literal(true, { error: 'É preciso aceitar os Termos de Uso' }),
  acceptPrivacy: z.literal(true, { error: 'É preciso aceitar a Política de Privacidade' }),
  termsVersion: z.string(),
  privacyVersion: z.string(),
});

/** Mascara e-mail para exibição pública: an***@exemplo.com. */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(3, user.length - 2))}@${domain}`;
}

/** Sessões ativas do usuário (E1.6). */
export interface UserSession {
  id: string;
  ipAddress: string;
  startedAt: string;
  lastAccessAt: string;
  current: boolean;
}

/** Cadastro de contratante pelo superadmin (E1.5). */
export interface ProvisionTenantResponse {
  tenantId: string;
  syndicInvite: CreateInvitationResponse;
}

export interface PlatformTenantListItem {
  id: string;
  legalName: string;
  cnpj: string;
  segment: string;
  subtype: string;
  status: string;
  contractedUnits: number;
  createdAt: string;
}
