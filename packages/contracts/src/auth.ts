import { z } from 'zod';
import { EMAIL_RE, isValidCPF, isValidCNPJ } from './validators.js';
import { ROLES } from './domain.js';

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

export const cnpjSchema = z.string().refine(isValidCNPJ, 'CNPJ inválido');
export const cepSchema = z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido');

export const tenantOnboardingRequestSchema = z.object({
  legalName: z.string().trim().min(3).max(200),
  cnpj: cnpjSchema,
  segment: z.enum(['condominium', 'business']),
  subtype: z.enum([
    'vertical',
    'horizontal',
    'mixed',
    'commercial',
    'allotment',
    'restaurant',
    'workshop',
    'clinic',
    'retail',
    'office',
    'other',
  ]),
  address: z.object({
    cep: cepSchema,
    street: z.string().min(2),
    number: z.string().min(1),
    city: z.string().min(2),
    uf: z.string().length(2),
  }),
  contractedUnits: z.number().int().positive(),
  syndic: z.object({
    email: z.string().regex(EMAIL_RE, 'E-mail inválido'),
    displayName: z.string().min(2),
    mandateEnd: z.iso.date(),
  }),
});
export type TenantOnboardingRequest = z.infer<typeof tenantOnboardingRequestSchema>;

export const roleSchema = z.enum(ROLES);

export const apiErrorCodes = [
  'INVALID_CREDENTIALS',
  'MFA_INVALID',
  'LOCKED',
  'INVITE_EXPIRED',
  'INVITE_CONSUMED',
  'TENANT_SUSPENDED',
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
] as const;
export type ApiErrorCode = (typeof apiErrorCodes)[number];
export interface ApiError {
  code: ApiErrorCode;
  message: string;
  fields?: Record<string, string>;
}
