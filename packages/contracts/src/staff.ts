import { z } from 'zod';
import { isValidCNPJ } from './validators.js';
import { personInputSchema, type PersonSummary } from './registry.js';

/**
 * Colaboradores e empresas terceirizadas (M02, E2.7 e E2.8, sprint S4).
 * Colaborador = pessoa + vínculo de trabalho com janela de acesso. Não é folha/RH.
 */

export const STAFF_SCOPES = ['tenant_staff', 'unit_staff', 'service_provider'] as const;
export type StaffScope = (typeof STAFF_SCOPES)[number];
export const STAFF_SCOPE_LABELS: Record<StaffScope, string> = {
  tenant_staff: 'Equipe do condomínio',
  unit_staff: 'Das unidades',
  service_provider: 'Prestadores eventuais',
};

export const STAFF_FUNCTIONS = [
  'doorman',
  'janitor',
  'cleaning',
  'gardener',
  'security',
  'admin',
  'maintenance',
  'housekeeper',
  'nanny',
  'caregiver',
  'driver',
  'waiter',
  'cook',
  'mechanic',
  'receptionist',
  'technician',
  'other',
] as const;
export type StaffFunction = (typeof STAFF_FUNCTIONS)[number];
export const STAFF_FUNCTION_LABELS: Record<StaffFunction, string> = {
  doorman: 'Porteiro(a)',
  janitor: 'Zelador(a)',
  cleaning: 'Limpeza',
  gardener: 'Jardineiro(a)',
  security: 'Segurança',
  admin: 'Administrativo',
  maintenance: 'Manutenção',
  housekeeper: 'Empregada doméstica / diarista',
  nanny: 'Babá',
  caregiver: 'Cuidador(a)',
  driver: 'Motorista',
  waiter: 'Garçom/garçonete',
  cook: 'Cozinheiro(a)',
  mechanic: 'Mecânico(a)',
  receptionist: 'Recepcionista',
  technician: 'Técnico(a)',
  other: 'Outra',
};

export const EMPLOYMENT_TYPES = ['clt', 'outsourced', 'freelancer', 'temporary'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  clt: 'CLT (contratação própria)',
  outsourced: 'Terceirizado (empresa)',
  freelancer: 'Autônomo / diarista',
  temporary: 'Temporário',
};

export const STAFF_DOCUMENT_KINDS = ['aso', 'nr35', 'nr10', 'contract', 'id_document', 'background_check', 'other'] as const;
export type StaffDocumentKind = (typeof STAFF_DOCUMENT_KINDS)[number];
export const STAFF_DOCUMENT_LABELS: Record<StaffDocumentKind, string> = {
  aso: 'ASO (atestado de saúde ocupacional)',
  nr35: 'NR-35 (trabalho em altura)',
  nr10: 'NR-10 (eletricidade)',
  contract: 'Contrato',
  id_document: 'Documento de identidade',
  background_check: 'Antecedentes',
  other: 'Outro',
};

export const WEEKDAY_LABELS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'] as const;
export const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

// ---------- Janela de acesso ----------
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const accessWindowSchema = z
  .object({
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Escolha ao menos um dia')
      .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
    startTime: z.string().regex(HHMM, 'Horário inválido (HH:mm)'),
    endTime: z.string().regex(HHMM, 'Horário inválido (HH:mm)'),
  })
  .refine((w) => w.startTime !== w.endTime, { message: 'Início e fim não podem ser iguais', path: ['endTime'] });
export type AccessWindow = z.infer<typeof accessWindowSchema>;

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * O momento (dia da semana 0–6 e minuto do dia, no fuso do condomínio) cai em alguma janela?
 * Janela com fim antes do início vira a noite: "22:00–06:00" na segunda cobre segunda 22h até terça 6h.
 */
export function isWithinWindows(windows: readonly AccessWindow[], weekday: number, minuteOfDay: number): boolean {
  return windows.some((w) => {
    const start = toMinutes(w.startTime);
    const end = toMinutes(w.endTime);
    if (start < end) return w.weekdays.includes(weekday) && minuteOfDay >= start && minuteOfDay < end;
    const yesterday = (weekday + 6) % 7;
    return (w.weekdays.includes(weekday) && minuteOfDay >= start) || (w.weekdays.includes(yesterday) && minuteOfDay < end);
  });
}

/** "Seg, Qua, Sex · 08:00–17:00" (e "Seg a Sex" para dias seguidos). */
export function describeWindow(w: AccessWindow): string {
  const d = w.weekdays;
  const consecutive = d.length >= 3 && d.every((v, i) => i === 0 || v === d[i - 1]! + 1);
  const days = d.length === 7 ? 'Todos os dias' : consecutive ? `${WEEKDAY_SHORT[d[0]!]} a ${WEEKDAY_SHORT[d.at(-1)!]}` : d.map((x) => WEEKDAY_SHORT[x]).join(', ');
  const overnight = toMinutes(w.endTime) < toMinutes(w.startTime) ? ' (vira a noite)' : '';
  return `${days} · ${w.startTime}–${w.endTime}${overnight}`;
}

// ---------- Colaborador ----------
const optionalUuid = z.uuid().nullable().optional();
const isoDate = z.iso.date('Data inválida');

export const staffInputSchema = z
  .object({
    personId: z.uuid().optional(),
    person: personInputSchema.optional(),
    scope: z.enum(STAFF_SCOPES, { error: 'Escolha o escopo' }),
    function: z.enum(STAFF_FUNCTIONS, { error: 'Escolha a função' }),
    jobTitle: z.string().trim().max(80).optional().transform((v) => v || undefined),
    unitId: optionalUuid,
    serviceCompanyId: optionalUuid,
    employmentType: z.enum(EMPLOYMENT_TYPES, { error: 'Escolha o tipo de contratação' }),
    accessWindows: z.array(accessWindowSchema).min(1, 'Informe ao menos uma janela de acesso').max(14),
    validFrom: isoDate,
    validTo: isoDate.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (Boolean(v.personId) === Boolean(v.person)) ctx.addIssue({ code: 'custom', path: ['personId'], message: 'Escolha uma pessoa cadastrada ou cadastre uma nova' });
    if (v.scope === 'unit_staff' && !v.unitId) ctx.addIssue({ code: 'custom', path: ['unitId'], message: 'Escolha a unidade' });
    if (v.employmentType === 'outsourced' && !v.serviceCompanyId) ctx.addIssue({ code: 'custom', path: ['serviceCompanyId'], message: 'Escolha a empresa terceirizada' });
    if (v.validTo && v.validTo < v.validFrom) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'O fim precisa ser depois do início' });
    if (v.scope === 'service_provider' && !v.validTo) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'Prestador eventual precisa de data de fim' });
  })
  .transform((v) => ({ ...v, unitId: v.scope === 'unit_staff' ? v.unitId! : null, serviceCompanyId: v.employmentType === 'outsourced' ? v.serviceCompanyId! : null }));
export type StaffInput = z.infer<typeof staffInputSchema>;

/** Edição do vínculo (a pessoa é editada no cadastro de pessoas). Exige a versão lida (409 se mudou). */
export const staffUpdateSchema = z
  .object({
    version: z.number().int().min(1),
    function: z.enum(STAFF_FUNCTIONS),
    jobTitle: z.string().trim().max(80).optional().transform((v) => v || undefined),
    serviceCompanyId: optionalUuid,
    employmentType: z.enum(EMPLOYMENT_TYPES),
    accessWindows: z.array(accessWindowSchema).min(1, 'Informe ao menos uma janela de acesso').max(14),
    validFrom: isoDate,
    validTo: isoDate.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.employmentType === 'outsourced' && !v.serviceCompanyId) ctx.addIssue({ code: 'custom', path: ['serviceCompanyId'], message: 'Escolha a empresa terceirizada' });
    if (v.validTo && v.validTo < v.validFrom) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'O fim precisa ser depois do início' });
  })
  .transform((v) => ({ ...v, serviceCompanyId: v.employmentType === 'outsourced' ? v.serviceCompanyId! : null }));
export type StaffUpdate = z.infer<typeof staffUpdateSchema>;

export const staffReasonSchema = z.object({ reason: z.string().trim().min(3, 'Informe o motivo').max(300) });

export type StaffStatus = 'active' | 'suspended' | 'ended';
/** Situação do acesso hoje: considera status e validade. */
export type StaffAccessState = 'active' | 'scheduled' | 'expired' | 'suspended' | 'ended';
export const STAFF_ACCESS_LABELS: Record<StaffAccessState, string> = {
  active: 'Ativo',
  scheduled: 'Começa depois',
  expired: 'Validade vencida',
  suspended: 'Suspenso',
  ended: 'Encerrado',
};

export function staffAccessState(s: { status: StaffStatus; validFrom: string; validTo: string | null }, today: string): StaffAccessState {
  if (s.status !== 'active') return s.status;
  if (s.validFrom > today) return 'scheduled';
  if (s.validTo && s.validTo < today) return 'expired';
  return 'active';
}

// ---------- Documentos ----------
export const staffDocumentInputSchema = z.object({
  kind: z.enum(STAFF_DOCUMENT_KINDS, { error: 'Escolha o tipo' }),
  description: z.string().trim().max(160).optional().transform((v) => v || undefined),
  expiresAt: isoDate.nullable().optional(),
});
export type StaffDocumentInput = z.infer<typeof staffDocumentInputSchema>;

export const DOCUMENT_ALERT_DAYS = 30;
export type DocumentState = 'valid' | 'expiring' | 'expired' | 'no_expiry';

/** Vencido, vence em até 30 dias, válido ou sem validade. Datas ISO (aaaa-mm-dd). */
export function documentState(expiresAt: string | null, today: string): DocumentState {
  if (!expiresAt) return 'no_expiry';
  if (expiresAt < today) return 'expired';
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + DOCUMENT_ALERT_DAYS);
  return expiresAt <= limit.toISOString().slice(0, 10) ? 'expiring' : 'valid';
}

// ---------- Empresas terceirizadas ----------
export const serviceCompanyInputSchema = z
  .object({
    legalName: z.string().trim().min(2, 'Informe a razão social').max(160),
    cnpj: z
      .string()
      .trim()
      .refine((v) => isValidCNPJ(v), 'CNPJ inválido')
      .transform((v) => v.replace(/\D/g, '')),
    serviceType: z.string().trim().min(2, 'Informe o serviço').max(80),
    contractStart: isoDate,
    contractEnd: isoDate.nullable().optional(),
    contactName: z.string().trim().max(120).optional().transform((v) => v || undefined),
    contactPhone: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^\+?\d{10,13}$/.test(v.replace(/[\s()-]/g, '')), 'Telefone inválido')
      .transform((v) => (v ? v.replace(/[\s()-]/g, '') : undefined)),
  })
  .refine((v) => !v.contractEnd || v.contractEnd >= v.contractStart, { message: 'O fim precisa ser depois do início', path: ['contractEnd'] });
export type ServiceCompanyInput = z.infer<typeof serviceCompanyInputSchema>;

export const endCompanySchema = z.object({
  reason: z.string().trim().min(3, 'Informe o motivo').max(300),
  endsOn: isoDate.optional(),
});

export function formatCNPJ(cnpj: string): string {
  const d = cnpj.replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : cnpj;
}

// ---------- Visões ----------
export interface ServiceCompanyView {
  id: string;
  legalName: string;
  cnpj: string;
  serviceType: string;
  contractStart: string;
  contractEnd: string | null;
  contactName: string | null;
  contactPhone: string | null;
  active: boolean;
  endReason: string | null;
  activeStaff: number;
}

export interface StaffListItem {
  id: string;
  personId: string;
  fullName: string;
  scope: StaffScope;
  function: StaffFunction;
  jobTitle: string | null;
  employmentType: EmploymentType;
  companyName: string | null;
  unitLabel: string | null;
  accessState: StaffAccessState;
  validTo: string | null;
  /** Documento que vence primeiro (ativos com validade). */
  nextDocument: { kind: StaffDocumentKind; expiresAt: string; state: DocumentState } | null;
}

export interface StaffDocumentView {
  id: string;
  kind: StaffDocumentKind;
  description: string | null;
  expiresAt: string | null;
  state: DocumentState;
  createdAt: string;
}

export interface StaffDetail {
  id: string;
  version: number;
  person: PersonSummary;
  scope: StaffScope;
  function: StaffFunction;
  jobTitle: string | null;
  unitId: string | null;
  unitLabel: string | null;
  serviceCompanyId: string | null;
  companyName: string | null;
  employmentType: EmploymentType;
  accessWindows: AccessWindow[];
  validFrom: string;
  validTo: string | null;
  status: StaffStatus;
  accessState: StaffAccessState;
  suspendReason: string | null;
  endReason: string | null;
  documents: StaffDocumentView[];
}
