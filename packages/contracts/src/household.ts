import { z } from 'zod';

/**
 * Perfil do contratante (E2.5), composição do lar (E2.6) e painel de cadastro (E2.9).
 * Tudo configuração: nenhum rótulo ou regra fica fixo por cliente.
 */

// ---------- Perfil e nomenclatura ----------
export const CONCIERGE_KINDS = ['own_staff', 'outsourced', 'remote', 'hybrid', 'none'] as const;
export type ConciergeKind = (typeof CONCIERGE_KINDS)[number];
export const CONCIERGE_LABELS: Record<ConciergeKind, string> = {
  own_staff: 'Equipe própria',
  outsourced: 'Terceirizada',
  remote: 'Portaria remota',
  hybrid: 'Híbrida',
  none: 'Sem portaria',
};

export interface Labels {
  structure: string;
  unit: string;
}

const DEFAULT_LABELS: Record<string, Labels> = {
  vertical: { structure: 'Torre', unit: 'Apartamento' },
  horizontal: { structure: 'Quadra', unit: 'Casa' },
  mixed: { structure: 'Torre', unit: 'Unidade' },
  commercial: { structure: 'Torre', unit: 'Sala' },
  allotment: { structure: 'Quadra', unit: 'Lote' },
};

/** Rótulos padrão do subtipo; contratantes empresariais (segment "business") usam Filial/Setor. */
export function defaultLabels(segment: string, subtype: string): Labels {
  if (segment === 'business') return { structure: 'Filial', unit: 'Setor' };
  return DEFAULT_LABELS[subtype] ?? { structure: 'Bloco', unit: 'Unidade' };
}

export function effectiveLabels(p: { segment: string; subtype: string; labelStructure?: string | null; labelUnit?: string | null }): Labels {
  const d = defaultLabels(p.segment, p.subtype);
  return { structure: p.labelStructure?.trim() || d.structure, unit: p.labelUnit?.trim() || d.unit };
}

/** Plural simples em português: Setor → Setores, Lote → Lotes, Salão → Salões. */
export function pluralize(word: string): string {
  const w = word.trim();
  if (/ão$/i.test(w)) return w.replace(/ão$/i, 'ões');
  if (/[rzs]$/i.test(w) && !/s$/i.test(w)) return `${w}es`;
  if (/s$/i.test(w)) return w;
  return `${w}s`;
}

/** Concordância de gênero para "Novo/Nova" a partir do rótulo (Casa → Nova, Flat → Novo). */
export const newWord = (label: string) => (/a$/i.test(label.trim()) ? 'Nova' : 'Novo');

/** "Minha casa", "Meu apartamento". */
export const myWord = (label: string) => (newWord(label) === 'Nova' ? 'Minha' : 'Meu');

/** Contratante empresarial não tem moradores, pets nem composição do lar. */
export const hasResidents = (segment: string) => segment !== 'business';

export const tenantProfileSchema = z.object({
  // nullish: o mesmo schema valida no navegador e na API (a saída do primeiro é a entrada do segundo).
  tradeName: z.string().trim().max(120).nullish().transform((v) => v || null),
  concierge: z.enum(CONCIERGE_KINDS).nullish(),
  labelStructure: z.string().trim().max(30, 'Máximo de 30 caracteres').nullish().transform((v) => v || null),
  labelUnit: z.string().trim().max(30, 'Máximo de 30 caracteres').nullish().transform((v) => v || null),
});
export type TenantProfileInput = z.infer<typeof tenantProfileSchema>;

export interface TenantProfileView {
  id: string;
  legalName: string;
  tradeName: string | null;
  segment: string;
  subtype: string;
  concierge: ConciergeKind | null;
  labels: Labels;
  defaultLabels: Labels;
  /** Rótulos personalizados (nulos = padrão do subtipo). */
  labelStructure: string | null;
  labelUnit: string | null;
  contractedUnits: number;
}

// ---------- Composição do lar ----------
export const OCCUPANCY_STATUSES = ['occupied_owner', 'occupied_tenant', 'vacant', 'under_renovation', 'for_rent', 'for_sale'] as const;
export type OccupancyStatus = (typeof OCCUPANCY_STATUSES)[number];
export const OCCUPANCY_STATUS_LABELS: Record<OccupancyStatus, string> = {
  occupied_owner: 'Ocupada pelo proprietário',
  occupied_tenant: 'Ocupada por inquilino',
  vacant: 'Vaga',
  under_renovation: 'Em reforma',
  for_rent: 'Para alugar',
  for_sale: 'À venda',
};
export const MAX_DECLARED_RESIDENTS = 30;

export const householdInputSchema = z.object({
  occupancyStatus: z.enum(OCCUPANCY_STATUSES, { error: 'Escolha a situação' }).nullable().optional(),
  declaredCount: z.number({ error: 'Informe a quantidade' }).int('Use um número inteiro').min(0).max(MAX_DECLARED_RESIDENTS, `No máximo ${MAX_DECLARED_RESIDENTS} pessoas`).nullable().optional(),
});
export type HouseholdInput = z.infer<typeof householdInputSchema>;

/** A quantidade declarada nunca fica abaixo das pessoas cadastradas como residentes. */
export const effectiveDeclared = (declared: number | null | undefined, registered: number) => Math.max(declared ?? 0, registered);

export const RECENSUS_STALE_DAYS = 365;

export interface HouseholdView {
  unitId: string;
  occupancyStatus: OccupancyStatus | null;
  /** Pessoas com vínculo residente ativo (calculado). */
  registeredCount: number;
  declaredCount: number | null;
  declaredAt: string | null;
  lastReviewAt: string | null;
  reviewRequestedAt: string | null;
  /** Sem revisão há mais de 12 meses (ou nunca revisada com cadastro antigo). */
  stale: boolean;
}

// ---------- Painel de cadastro ----------
export interface RegistryDashboard {
  units: { total: number; contracted: number; occupied: number; vacant: number; unknown: number };
  residents: { registered: number; declared: number };
  vehicles: number;
  pets: number;
  withoutFinancialResponsible: number;
  stale: number;
  reviewRequested: number;
  /** Unidades revisadas depois da última solicitação (0–100); null sem campanha. */
  reviewDonePercent: number | null;
  staff: { active: number; documentsExpiring: number; documentsExpired: number };
}

// ---------- Minha unidade (visão do morador) ----------
export interface MyUnitSummary {
  id: string;
  code: string;
  structurePath: string;
  kind: string;
  reviewRequested: boolean;
}

export const directoryOptInSchema = z.object({ optIn: z.boolean() });
export interface MyProfile {
  personId: string | null;
  fullName: string;
  directoryOptIn: boolean;
}
