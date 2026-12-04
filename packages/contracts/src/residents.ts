import { z } from 'zod';
import { PRIVACY_VERSION } from './invitations.js';
import { VEHICLE_KINDS, type VehicleKind } from './registry.js';
import { EMAIL_RE, isValidPlate, normalizePlate } from './validators.js';

/**
 * Cartão de cadastro, etapa 2: link de cadastro dos moradores.
 * O superadmin libera o recurso no condomínio; o síndico ou a administração gera links (geral ou por bloco, com QR);
 * o morador escolhe a unidade e informa quem mora e os veículos, sem criar conta; o síndico aprova e o sistema
 * cria pessoas, vínculos e veículos. CPF não é pedido no link (minimização, LGPD).
 */

export const RESIDENT_LINK_DEFAULT_DAYS = 30;
export const RESIDENT_LINK_MAX_DAYS = 90;
export const RESIDENT_MAX_PEOPLE = 10;
export const RESIDENT_MAX_VEHICLES = 6;
/** Cadastros pendentes por unidade: evita enxurrada pelo mesmo link. */
export const RESIDENT_MAX_PENDING_PER_UNIT = 3;

/** Vínculos que o próprio morador pode declarar (funcionário da unidade fica com a administração). */
export const SIGNUP_RELATIONS = ['owner', 'tenant', 'resident', 'dependent'] as const;
export type SignupRelation = (typeof SIGNUP_RELATIONS)[number];
export const SIGNUP_RELATION_LABELS: Record<SignupRelation, string> = {
  owner: 'Proprietário(a)',
  tenant: 'Inquilino(a)',
  resident: 'Morador(a)',
  dependent: 'Dependente (filho, cônjuge, outro)',
};

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo de ${max} caracteres`)
    .optional()
    .transform((v) => v || undefined);

const phone = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^\d{10,11}$/.test(v.replace(/\D/g, '')), 'Celular com DDD, ex.: (11) 91234-5678')
  .transform((v) => (v ? v.replace(/\D/g, '') : undefined));

export const signupPersonSchema = z.object({
  fullName: z.string().trim().min(3, 'Informe o nome completo').max(160, 'Máximo de 160 caracteres'),
  relation: z.enum(SIGNUP_RELATIONS, { error: 'Escolha o vínculo' }),
  phone,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .refine((v) => !v || EMAIL_RE.test(v), 'E-mail inválido')
    .transform((v) => v || undefined),
  isFinancialResponsible: z.boolean().default(false),
});
export type SignupPerson = z.input<typeof signupPersonSchema>;

export const signupVehicleSchema = z
  .object({
    kind: z.enum(VEHICLE_KINDS, { error: 'Escolha o tipo' }),
    plate: z.string().trim().optional(),
    brand: optText(40),
    model: optText(60),
    color: optText(30),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'bicycle') return;
    if (!v.plate || !isValidPlate(v.plate)) ctx.addIssue({ code: 'custom', path: ['plate'], message: 'Placa inválida (ex.: ABC1D23 ou ABC-1234)' });
  })
  .transform((v) => ({ ...v, plate: v.kind === 'bicycle' ? undefined : v.plate ? normalizePlate(v.plate) : undefined }));
export type SignupVehicle = z.input<typeof signupVehicleSchema>;

export const residentSignupSchema = z
  .object({
    unitId: z.uuid('Escolha a sua unidade'),
    people: z.array(signupPersonSchema).min(1, 'Informe pelo menos uma pessoa').max(RESIDENT_MAX_PEOPLE, `No máximo ${RESIDENT_MAX_PEOPLE} pessoas`),
    vehicles: z.array(signupVehicleSchema).max(RESIDENT_MAX_VEHICLES, `No máximo ${RESIDENT_MAX_VEHICLES} veículos`).default([]),
    acceptPrivacy: z.literal(true, { error: 'É preciso aceitar a Política de Privacidade' }),
    declareTruth: z.literal(true, { error: 'Confirme que as informações são verdadeiras' }),
    privacyVersion: z.literal(PRIVACY_VERSION),
  })
  .superRefine((d, ctx) => {
    if (!d.people.some((p) => p.relation === 'owner' || p.relation === 'tenant'))
      ctx.addIssue({ code: 'custom', path: ['people'], message: 'Informe o proprietário ou o inquilino da unidade' });
    if (!d.people[0]?.phone) ctx.addIssue({ code: 'custom', path: ['people', 0, 'phone'], message: 'Informe um celular para contato' });
    if (d.people.filter((p) => p.isFinancialResponsible).length > 1)
      ctx.addIssue({ code: 'custom', path: ['people'], message: 'Marque só um responsável pelo pagamento' });
    d.people.forEach((p, i) => {
      if (p.isFinancialResponsible && p.relation === 'dependent')
        ctx.addIssue({
          code: 'custom',
          path: ['people', i, 'isFinancialResponsible'],
          message: 'O responsável pelo pagamento é o proprietário, inquilino ou morador',
        });
    });
    const plates = new Set<string>();
    d.vehicles.forEach((v, i) => {
      if (!v.plate) return;
      if (plates.has(v.plate)) ctx.addIssue({ code: 'custom', path: ['vehicles', i, 'plate'], message: 'Placa repetida' });
      plates.add(v.plate);
    });
  });
export type ResidentSignupInput = z.input<typeof residentSignupSchema>;
export type ResidentSignup = z.output<typeof residentSignupSchema>;
export type ResidentSignupData = Pick<ResidentSignup, 'people' | 'vehicles'>;

// ---------- Links ----------
export const createResidentLinkSchema = z.object({
  label: z.string().trim().min(2, 'Dê um nome ao link (ex.: Geral, Bloco A)').max(80),
  structureId: z.uuid().nullable().optional(),
  validDays: z.coerce
    .number()
    .int()
    .min(1, 'Mínimo de 1 dia')
    .max(RESIDENT_LINK_MAX_DAYS, `Máximo de ${RESIDENT_LINK_MAX_DAYS} dias`)
    .default(RESIDENT_LINK_DEFAULT_DAYS),
});
export type CreateResidentLinkInput = z.input<typeof createResidentLinkSchema>;

export interface ResidentLinkItem {
  id: string;
  label: string;
  structureId: string | null;
  structureName: string | null;
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
  expired: boolean;
  pending: number;
  approved: number;
}
export interface CreatedResidentLink {
  id: string;
  /** Só aparece na criação: o banco guarda apenas o hash do token. */
  url: string;
  expiresAt: string;
}
export interface ResidentSignupSettings {
  enabled: boolean;
  enabledAt: string | null;
}

// ---------- Página pública ----------
export interface PublicUnitOption {
  id: string;
  code: string;
  group: string | null;
}
export interface ResidentLinkPublicView {
  tenantName: string;
  label: string;
  groupName: string | null;
  expiresAt: string;
  units: PublicUnitOption[];
  privacyVersion: string;
}

// ---------- Revisão ----------
export const REGISTRATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];
export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = { pending: 'Aguardando aprovação', approved: 'Aprovado', rejected: 'Recusado' };

export interface RegistrationListItem {
  id: string;
  status: RegistrationStatus;
  unitId: string;
  unitLabel: string;
  linkLabel: string;
  submittedAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
  people: { fullName: string; relation: SignupRelation; phone: string | null; email: string | null; isFinancialResponsible: boolean }[];
  vehicles: { kind: VehicleKind; plateMasked: string | null; brand?: string; model?: string; color?: string }[];
  /** Avisos para quem aprova: unidade já tem responsável financeiro, placa já cadastrada, pessoa com o mesmo nome. */
  warnings: string[];
}
export const rejectRegistrationSchema = z.object({ reason: z.string().trim().min(5, 'Explique o motivo (o morador não vê, fica no histórico)').max(500) });

/** Placa mascarada para listas: ABC1D23 → ABC•••3. */
export function maskPlate(plate: string): string {
  return plate.length < 4 ? '•••' : `${plate.slice(0, 3)}•••${plate.slice(-1)}`;
}
