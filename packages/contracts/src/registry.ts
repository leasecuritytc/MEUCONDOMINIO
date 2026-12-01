import { z } from 'zod';
import { EMAIL_RE, isValidCPF, isValidPlate, normalizePlate } from './validators.js';

/**
 * Cadastro do condomínio (M02, sprint S3): estrutura, unidades, pessoas, vínculos, veículos e pets.
 * Nada é apagado: registros são encerrados com data e motivo (invariante 7).
 */

// ---------- Estrutura ----------
export const STRUCTURE_KINDS = ['block', 'tower', 'wing', 'floor', 'street', 'court', 'sector'] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];
export const STRUCTURE_KIND_LABELS: Record<StructureKind, string> = {
  block: 'Bloco',
  tower: 'Torre',
  wing: 'Ala',
  floor: 'Andar',
  street: 'Rua',
  court: 'Quadra',
  sector: 'Setor',
};
export const MAX_STRUCTURE_DEPTH = 3;

const name = (label: string, max = 80) => z.string().trim().min(1, `Informe ${label}`).max(max, `Máximo de ${max} caracteres`);

export const structureInputSchema = z.object({
  parentId: z.uuid().nullable().optional(),
  kind: z.enum(STRUCTURE_KINDS, { error: 'Escolha o tipo' }),
  name: name('o nome'),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});
export type StructureInput = z.infer<typeof structureInputSchema>;

export interface StructureNode {
  id: string;
  parentId: string | null;
  kind: StructureKind;
  name: string;
  sortOrder: number;
  unitCount: number;
  children: StructureNode[];
}

// ---------- Unidades ----------
export const UNIT_KINDS = ['apartment', 'house', 'lot', 'commercial_room', 'store', 'garage', 'other'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];
export const UNIT_KIND_LABELS: Record<UnitKind, string> = {
  apartment: 'Apartamento',
  house: 'Casa',
  lot: 'Lote',
  commercial_room: 'Sala comercial',
  store: 'Loja',
  garage: 'Garagem',
  other: 'Outro',
};

/** Decimal em texto (evita float): "54,30" ou "54.30" → "54.30". */
const decimalText = (label: string, scale: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim().replace(',', '.'))
    .refine((v) => v === '' || new RegExp(`^\\d{1,9}(\\.\\d{1,${scale}})?$`).test(v), `${label} inválida`)
    .transform((v) => (v === '' ? null : v));

export const unitInputSchema = z.object({
  structureId: z.uuid().nullable().optional(),
  code: name('a identificação', 30),
  kind: z.enum(UNIT_KINDS, { error: 'Escolha o tipo' }),
  floor: z.number().int().min(-10).max(300).nullable().optional(),
  areaM2: decimalText('Área', 2).nullable().optional(),
  idealFraction: decimalText('Fração ideal', 8).nullable().optional(),
  parkingSpots: z.number().int().min(0).max(50).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type UnitInput = z.infer<typeof unitInputSchema>;

export const endRecordSchema = z.object({
  reason: z.string().trim().min(3, 'Informe o motivo').max(300),
  endsOn: z.iso.date('Data inválida').optional(),
});
export type EndRecordInput = z.infer<typeof endRecordSchema>;

/** Gerador de unidades em lote (E2.1). */
export const unitBulkSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('floors'),
    structureId: z.uuid().nullable().optional(),
    kind: z.enum(UNIT_KINDS).default('apartment'),
    floorFrom: z.number().int().min(-5).max(200),
    floorTo: z.number().int().min(-5).max(200),
    unitsPerFloor: z.number().int().min(1).max(40),
    /** Dígitos do número dentro do andar: 2 → 101, 102…; 1 → 11, 12… */
    digits: z.number().int().min(1).max(2).default(2),
  }),
  z.object({
    mode: z.literal('sequence'),
    structureId: z.uuid().nullable().optional(),
    kind: z.enum(UNIT_KINDS).default('house'),
    prefix: z.string().max(20).default(''),
    from: z.number().int().min(0).max(100000),
    to: z.number().int().min(0).max(100000),
    pad: z.number().int().min(0).max(5).default(0),
  }),
]);
export type UnitBulkInput = z.infer<typeof unitBulkSchema>;
export const MAX_BULK_UNITS = 2000;

export interface GeneratedUnit {
  code: string;
  floor: number | null;
}

/** Gera os códigos das unidades. Puro: a API usa o mesmo cálculo da prévia na tela. */
export function generateUnitCodes(input: UnitBulkInput): GeneratedUnit[] {
  const out: GeneratedUnit[] = [];
  if (input.mode === 'floors') {
    const [a, b] = input.floorFrom <= input.floorTo ? [input.floorFrom, input.floorTo] : [input.floorTo, input.floorFrom];
    for (let f = a; f <= b; f++) {
      for (let n = 1; n <= input.unitsPerFloor; n++) {
        const label = f === 0 ? 'T' : f < 0 ? `S${-f}` : String(f);
        out.push({ code: `${label}${String(n).padStart(input.digits, '0')}`, floor: f });
      }
    }
  } else {
    const [a, b] = input.from <= input.to ? [input.from, input.to] : [input.to, input.from];
    for (let n = a; n <= b; n++) out.push({ code: `${input.prefix}${String(n).padStart(input.pad, '0')}`.trim(), floor: null });
  }
  return out;
}

export interface UnitListItem {
  id: string;
  code: string;
  kind: UnitKind;
  structureId: string | null;
  structurePath: string;
  floor: number | null;
  residents: number;
  vehicles: number;
  financialResponsible: string | null;
  active: boolean;
}

// ---------- Pessoas e vínculos ----------
export const OCCUPANCY_RELATIONS = ['owner', 'tenant', 'dependent', 'resident', 'employee'] as const;
export type OccupancyRelation = (typeof OCCUPANCY_RELATIONS)[number];
export const OCCUPANCY_LABELS: Record<OccupancyRelation, string> = {
  owner: 'Proprietário(a)',
  tenant: 'Inquilino(a)',
  dependent: 'Dependente',
  resident: 'Morador(a)',
  employee: 'Funcionário(a) da unidade',
};

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));

export const personInputSchema = z.object({
  fullName: name('o nome completo', 160),
  cpf: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || isValidCPF(v), 'CPF inválido')
    .transform((v) => (v ? v.replace(/\D/g, '') : undefined)),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .refine((v) => !v || EMAIL_RE.test(v), 'E-mail inválido')
    .transform((v) => (v ? v : undefined)),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\+?\d{10,13}$/.test(v.replace(/[\s()-]/g, '')), 'Telefone inválido')
    .transform((v) => (v ? v.replace(/[\s()-]/g, '') : undefined)),
  birthDate: z.iso.date('Data inválida').optional().or(z.literal('').transform(() => undefined)),
  notes: optionalText(500),
});
export type PersonInput = z.infer<typeof personInputSchema>;

export const occupancyInputSchema = z
  .object({
    personId: z.uuid().optional(),
    person: personInputSchema.optional(),
    relation: z.enum(OCCUPANCY_RELATIONS, { error: 'Escolha o vínculo' }),
    isFinancialResponsible: z.boolean().default(false),
    /** Proprietário que não mora na unidade continua "owner", mas não conta como residente. */
    isResident: z.boolean().default(true),
    startsOn: z.iso.date('Data inválida').optional(),
  })
  .refine((v) => Boolean(v.personId) !== Boolean(v.person), { message: 'Escolha uma pessoa cadastrada ou cadastre uma nova', path: ['personId'] });
export type OccupancyInput = z.infer<typeof occupancyInputSchema>;

export interface PersonSummary {
  id: string;
  fullName: string;
  cpfMasked: string | null;
  email: string | null;
  phone: string | null;
  birthDate: string | null;
  hasLogin: boolean;
}

export interface OccupancyView {
  id: string;
  relation: OccupancyRelation;
  isFinancialResponsible: boolean;
  isResident: boolean;
  startsOn: string;
  endsOn: string | null;
  endReason: string | null;
  person: PersonSummary;
}

/** Mascara CPF para exibição: ***.982.247-** (LGPD: nunca o número inteiro na tela). */
export function maskCPF(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : '***';
}

// ---------- Veículos ----------
export const VEHICLE_KINDS = ['car', 'motorcycle', 'truck', 'bicycle', 'other'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export const VEHICLE_KIND_LABELS: Record<VehicleKind, string> = {
  car: 'Carro',
  motorcycle: 'Moto',
  truck: 'Caminhonete/caminhão',
  bicycle: 'Bicicleta',
  other: 'Outro',
};

export const vehicleInputSchema = z
  .object({
    kind: z.enum(VEHICLE_KINDS, { error: 'Escolha o tipo' }),
    plate: z.string().trim().optional(),
    brand: optionalText(40),
    model: optionalText(60),
    color: optionalText(30),
    personId: z.uuid().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'bicycle') return;
    if (!v.plate || !isValidPlate(v.plate)) ctx.addIssue({ code: 'custom', path: ['plate'], message: 'Placa inválida (ex.: ABC1D23 ou ABC-1234)' });
  })
  .transform((v) => ({ ...v, plate: v.plate ? normalizePlate(v.plate) : undefined }));
export type VehicleInput = z.infer<typeof vehicleInputSchema>;

export interface VehicleView {
  id: string;
  kind: VehicleKind;
  plate: string | null;
  brand: string | null;
  model: string | null;
  color: string | null;
  personId: string | null;
}

// ---------- Pets ----------
export const PET_SPECIES = ['dog', 'cat', 'bird', 'other'] as const;
export type PetSpecies = (typeof PET_SPECIES)[number];
export const PET_SPECIES_LABELS: Record<PetSpecies, string> = { dog: 'Cachorro', cat: 'Gato', bird: 'Ave', other: 'Outro' };
export const PET_SIZES = ['small', 'medium', 'large'] as const;
export const PET_SIZE_LABELS: Record<(typeof PET_SIZES)[number], string> = { small: 'Pequeno', medium: 'Médio', large: 'Grande' };

export const petInputSchema = z.object({
  name: name('o nome', 60),
  species: z.enum(PET_SPECIES, { error: 'Escolha a espécie' }),
  breed: optionalText(60),
  size: z.enum(PET_SIZES).optional(),
  notes: optionalText(300),
});
export type PetInput = z.infer<typeof petInputSchema>;

export interface PetView {
  id: string;
  name: string;
  species: PetSpecies;
  breed: string | null;
  size: (typeof PET_SIZES)[number] | null;
  notes: string | null;
}

export interface UnitDetail {
  id: string;
  code: string;
  kind: UnitKind;
  structureId: string | null;
  structurePath: string;
  floor: number | null;
  areaM2: string | null;
  idealFraction: string | null;
  parkingSpots: number;
  notes: string | null;
  active: boolean;
  endReason: string | null;
  occupancies: OccupancyView[];
  vehicles: VehicleView[];
  pets: PetView[];
}
