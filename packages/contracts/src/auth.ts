import { z } from 'zod';
import type { PlatformLevel, PlatformScope } from './platform.js';
import { EMAIL_RE, isValidCPF, isValidCNPJ } from './validators.js';
import { ROLES, type Role } from './domain.js';
import type { Permission } from './rbac.js';

/** Schemas Zod do M01 (login, MFA, convite, onboarding). Usados no front e no back. */

export const identifierSchema = z
  .string()
  .trim()
  .min(1, 'Informe seu e-mail ou CPF')
  .refine((v) => EMAIL_RE.test(v) || isValidCPF(v), 'Informe um e-mail ou CPF válido');

export const passwordSchema = z
  .string()
  .min(10, 'A senha deve ter pelo menos 10 caracteres')
  .max(128, 'A senha deve ter no máximo 128 caracteres');

export const loginRequestSchema = z.object({
  identifier: identifierSchema,
  password: z.string().min(1, 'Informe sua senha'),
  captchaToken: z.string().optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Primeira etapa do login (E1.1): só o identificador; a senha é digitada na página do Keycloak. */
export const loginStartSchema = z.object({ identifier: identifierSchema });
export type LoginStart = z.infer<typeof loginStartSchema>;

/** login_hint enviado ao Keycloak: e-mail em minúsculas ou CPF só com dígitos (username). */
export function toLoginHint(identifier: string): string {
  const v = identifier.trim();
  return EMAIL_RE.test(v) ? v.toLowerCase() : v.replace(/\D/g, '');
}

export const otpSchema = z.string().regex(/^\d{6}$/, 'O código tem 6 dígitos');

export const mfaVerifyRequestSchema = z.object({
  challengeId: z.uuid(),
  method: z.enum(['totp', 'webauthn', 'recovery_code']),
  code: z.string().optional(),
  assertion: z.unknown().optional(),
});

export const acceptInvitationRequestSchema = z
  .object({
    token: z.string().min(20),
    displayName: z.string().trim().min(2).max(120),
    cpf: z
      .string()
      .optional()
      .refine((v) => v === undefined || v === '' || isValidCPF(v), 'CPF inválido'),
    password: passwordSchema,
    passwordConfirm: z.string(),
    acceptTerms: z.literal(true, { error: 'É preciso aceitar os Termos de Uso' }),
    acceptPrivacy: z.literal(true, { error: 'É preciso aceitar a Política de Privacidade' }),
    termsVersion: z.string(),
    privacyVersion: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirm, {
    path: ['passwordConfirm'],
    message: 'As senhas não coincidem',
  });

export const cnpjSchema = z.string().trim().refine(isValidCNPJ, 'CNPJ inválido');
export const cepSchema = z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido');

export const tenantOnboardingRequestSchema = z.object({
  legalName: z.string().trim().min(3, 'Informe a razão social').max(200, 'Máximo de 200 caracteres'),
  cnpj: cnpjSchema,
  segment: z.enum(['condominium', 'business'], { error: 'Escolha o segmento' }),
  subtype: z.enum(
    ['vertical', 'horizontal', 'mixed', 'commercial', 'allotment', 'restaurant', 'workshop', 'clinic', 'retail', 'office', 'other'],
    { error: 'Escolha o tipo' },
  ),
  address: z.object({
    cep: cepSchema,
    street: z.string().trim().min(2, 'Informe o logradouro'),
    number: z.string().trim().min(1, 'Informe o número'),
    city: z.string().trim().min(2, 'Informe a cidade'),
    uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'UF com 2 letras'),
    neighborhood: z.string().trim().max(120).optional(),
    complement: z.string().trim().max(120).optional(),
  }),
  contractedUnits: z.number({ error: 'Informe a quantidade' }).int('Use um número inteiro').positive('Informe pelo menos 1 unidade').max(100000),
  syndic: z.object({
    email: z.string().trim().toLowerCase().regex(EMAIL_RE, 'E-mail inválido'),
    displayName: z.string().trim().min(2, 'Informe o nome'),
    mandateEnd: z.iso.date('Informe a data').refine((d) => d > new Date().toISOString().slice(0, 10), 'O mandato precisa terminar no futuro'),
  }),
});
export type TenantOnboardingRequest = z.infer<typeof tenantOnboardingRequestSchema>;

export const roleSchema = z.enum(ROLES);

export const apiErrorCodes = [
  'INVALID_CREDENTIALS',
  'MFA_INVALID',
  'MFA_REQUIRED',
  'STEP_UP_REQUIRED',
  'NO_MEMBERSHIP',
  'TENANT_REQUIRED',
  'LOCKED',
  'INVITE_EXPIRED',
  'INVITE_CONSUMED',
  'INVITE_INVALID',
  'INTAKE_INVALID',
  'INTAKE_EXPIRED',
  'INTAKE_LOCKED',
  'EMAIL_IN_USE',
  'TENANT_SUSPENDED',
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
] as const;
export type ApiErrorCode = (typeof apiErrorCodes)[number];
export interface ApiError {
  code: ApiErrorCode;
  message: string;
  fields?: Record<string, string>;
}

/** Resposta de GET /me (não exige condomínio selecionado). */
export interface MeResponse {
  /**
   * isPlatformAdmin = é O superadmin (único). platformLevel/platformScopes também cobrem os
   * admins subordinados, que usam só as áreas do console liberadas pelo superadmin.
   */
  user: { id: string; displayName: string; isPlatformAdmin: boolean; platformLevel: PlatformLevel | null; platformScopes: PlatformScope[] };
  authLevel: 'aal1' | 'aal2';
  memberships: Array<{ tenantId: string; tenantName: string; roles: Role[]; mfaRequired: boolean }>;
}

/** Resposta de GET /me/tenant (condomínio ativo). */
export interface CurrentTenantResponse {
  tenant: { id: string; legalName: string; segment: string; subtype: string; status: string } | null;
  roles: Role[];
  permissions: Permission[];
  units: string[];
}

export const tenantSelectSchema = z.object({ tenantId: z.uuid('Condomínio inválido') });
