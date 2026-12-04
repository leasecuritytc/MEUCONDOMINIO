import { z } from "zod";
import { cepSchema, cnpjSchema } from "./auth.js";
import { CONCIERGE_KINDS } from "./household.js";
import { PRIVACY_VERSION } from "./invitations.js";
import { generateUnitCodes, MAX_BULK_UNITS, UNIT_KINDS } from "./registry.js";
import { EMAIL_RE } from "./validators.js";

/**
 * Cartão de cadastro do condomínio, etapa 1: ficha do imóvel por link.
 * O superadmin gera o link; o síndico preenche sem conta, com rascunho salvo; o superadmin revisa e aprova.
 * Na aprovação nascem o contratante, a estrutura, as unidades, as áreas comuns e o convite do síndico.
 */

export const INTAKE_DEFAULT_DAYS = 7;
export const INTAKE_MAX_DAYS = 30;
export const INTAKE_MAX_FILES = 12;
export const INTAKE_MAX_FILE_BYTES = 15 * 1024 * 1024;
export const INTAKE_MAX_UNITS = 10000;

// ---------- Tipo do imóvel ----------
/**
 * Três tipos de condomínio, cada um com campos e montagem próprios:
 * - vertical: prédios ou torres de apartamentos (blocos, andares, apartamentos por andar);
 * - horizontal: casas em ruas ou vilas (ruas, casas por rua);
 * - fechado: condomínio ou loteamento fechado de lotes e casas, com muro e portaria (quadras, lotes por quadra).
 */
export const PROPERTY_KINDS = ["vertical", "horizontal", "closed"] as const;
export type PropertyKind = (typeof PROPERTY_KINDS)[number];
export const PROPERTY_KIND_LABELS: Record<
  PropertyKind,
  { label: string; hint: string }
> = {
  vertical: { label: "Vertical", hint: "Prédio ou torres de apartamentos" },
  horizontal: { label: "Horizontal", hint: "Casas em ruas ou vila" },
  closed: {
    label: "Fechado",
    hint: "Lotes e casas em quadras, com muro e portaria",
  },
};
/** Subtipo do contratante (rótulos padrão de bloco e unidade) a partir do tipo do imóvel. */
export const PROPERTY_KIND_TO_SUBTYPE: Record<PropertyKind, string> = {
  vertical: "vertical",
  horizontal: "horizontal",
  closed: "allotment",
};
export const HOUSE_STYLES = ["single_storey", "two_storey", "mixed"] as const;
export const HOUSE_STYLE_LABELS: Record<(typeof HOUSE_STYLES)[number], string> =
  {
    single_storey: "Térreas",
    two_storey: "Sobrados",
    mixed: "Térreas e sobrados",
  };

// ---------- Áreas comuns ----------
export const AMENITY_GROUPS = ["lazer", "esporte", "social", "apoio"] as const;
export type AmenityGroup = (typeof AMENITY_GROUPS)[number];
export const AMENITY_GROUP_LABELS: Record<AmenityGroup, string> = {
  lazer: "Lazer e bem-estar",
  esporte: "Esporte",
  social: "Social e eventos",
  apoio: "Apoio e serviços",
};

/** Catálogo de áreas comuns. A chave vira app.common_areas.kind; "other" leva nome livre. */
export const AMENITY_CATALOG = [
  { key: "pool_adult", label: "Piscina adulto", group: "lazer" },
  { key: "pool_kids", label: "Piscina infantil", group: "lazer" },
  { key: "pool_heated", label: "Piscina aquecida", group: "lazer" },
  { key: "sauna", label: "Sauna", group: "lazer" },
  { key: "spa", label: "Spa ou ofurô", group: "lazer" },
  { key: "playground", label: "Playground", group: "lazer" },
  { key: "toy_room", label: "Brinquedoteca", group: "lazer" },
  { key: "pet_place", label: "Espaço pet", group: "lazer" },
  { key: "garden", label: "Jardim ou praça", group: "lazer" },
  { key: "walking_track", label: "Pista de caminhada", group: "lazer" },
  { key: "cinema", label: "Cinema", group: "lazer" },
  { key: "gym", label: "Academia", group: "esporte" },
  { key: "court_multi", label: "Quadra poliesportiva", group: "esporte" },
  { key: "court_tennis", label: "Quadra de tênis", group: "esporte" },
  { key: "court_sand", label: "Quadra de areia", group: "esporte" },
  {
    key: "court_padel",
    label: "Quadra de padel ou beach tennis",
    group: "esporte",
  },
  { key: "soccer_field", label: "Campo de futebol", group: "esporte" },
  { key: "party_room", label: "Salão de festas", group: "social" },
  { key: "game_room", label: "Salão de jogos", group: "social" },
  { key: "gourmet", label: "Espaço gourmet", group: "social" },
  { key: "barbecue", label: "Churrasqueira", group: "social" },
  { key: "coworking", label: "Coworking", group: "social" },
  { key: "meeting_room", label: "Sala de reuniões", group: "social" },
  { key: "laundry", label: "Lavanderia", group: "apoio" },
  { key: "bike_rack", label: "Bicicletário", group: "apoio" },
  {
    key: "visitor_parking",
    label: "Estacionamento de visitantes",
    group: "apoio",
  },
  {
    key: "parcel_room",
    label: "Sala de encomendas ou armários",
    group: "apoio",
  },
  { key: "other", label: "Outra área", group: "apoio" },
] as const satisfies readonly {
  key: string;
  label: string;
  group: AmenityGroup;
}[];
export type AmenityKey = (typeof AMENITY_CATALOG)[number]["key"];
export const AMENITY_KEYS = AMENITY_CATALOG.map((a) => a.key) as unknown as [
  AmenityKey,
  ...AmenityKey[],
];
export const amenityLabel = (key: string): string =>
  AMENITY_CATALOG.find((a) => a.key === key)?.label ?? key;

/** Infraestrutura e segurança: ajuda a SECURITY3C a dimensionar portaria, câmeras e manutenção. */
export const INFRA_CATALOG = [
  { key: "elevators", label: "Elevadores" },
  { key: "generator", label: "Gerador" },
  { key: "water_tank", label: "Cisterna ou caixa-d’água coletiva" },
  { key: "piped_gas", label: "Gás encanado" },
  { key: "solar", label: "Energia solar" },
  { key: "ev_charger", label: "Carregador de carro elétrico" },
  { key: "cctv", label: "Câmeras (CFTV)" },
  {
    key: "access_control",
    label: "Controle de acesso (tag, biometria ou facial)",
  },
  { key: "auto_gate", label: "Portão automático" },
  { key: "electric_fence", label: "Cerca elétrica" },
  { key: "intercom", label: "Interfone" },
  { key: "fire_system", label: "Sistema de incêndio (hidrantes, alarme)" },
  { key: "spda", label: "Para-raios (SPDA)" },
  {
    key: "accessibility",
    label: "Acessibilidade (rampas, elevador acessível)",
  },
] as const;
export type InfraKey = (typeof INFRA_CATALOG)[number]["key"];
export const INFRA_KEYS = INFRA_CATALOG.map((i) => i.key) as unknown as [
  InfraKey,
  ...InfraKey[],
];

// ---------- Grupos (blocos, torres, ruas, quadras) ----------
export const INTAKE_GROUP_KINDS = [
  "none",
  "block",
  "tower",
  "street",
  "court",
  "sector",
] as const;
export type IntakeGroupKind = (typeof INTAKE_GROUP_KINDS)[number];
export const INTAKE_GROUP_KIND_LABELS: Record<IntakeGroupKind, string> = {
  none: "Sem divisão (prédio único)",
  block: "Bloco",
  tower: "Torre",
  street: "Rua",
  court: "Quadra",
  sector: "Setor",
};

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo de ${max} caracteres`)
    .optional()
    .transform((v) => (v ? v : undefined));
const optInt = (min: number, max: number, label: string) =>
  z
    .number({ error: `${label}: informe um número` })
    .int(`${label}: use um número inteiro`)
    .min(min, `${label}: mínimo ${min}`)
    .max(max, `${label}: máximo ${max}`)
    .optional();
const phoneSchema = z
  .string()
  .trim()
  .refine(
    (v) => /^\d{10,11}$/.test(v.replace(/\D/g, "")),
    "Telefone com DDD, ex.: (11) 91234-5678",
  );

export const intakeGroupSchema = z
  .object({
    kind: z.enum(INTAKE_GROUP_KINDS, { error: "Escolha o tipo" }),
    name: z.string().trim().max(80, "Máximo de 80 caracteres").default(""),
    unitKind: z.enum(UNIT_KINDS, { error: "Escolha o tipo de unidade" }),
    mode: z.enum(["floors", "sequence"]),
    floorFrom: optInt(-5, 200, "Primeiro andar"),
    floorTo: optInt(-5, 200, "Último andar"),
    unitsPerFloor: optInt(1, 40, "Unidades por andar"),
    digits: optInt(1, 2, "Dígitos"),
    prefix: z.string().trim().max(20).default(""),
    from: optInt(0, 100000, "Número inicial"),
    to: optInt(0, 100000, "Número final"),
    pad: optInt(0, 5, "Zeros à esquerda"),
    /** Cobertura: o último andar tem outra quantidade de unidades (ex.: 2 coberturas em vez de 4 apartamentos). */
    topFloorUnits: optInt(1, 40, "Unidades no último andar"),
    basementLevels: optInt(0, 10, "Subsolos"),
    elevators: optInt(0, 50, "Elevadores"),
  })
  .superRefine((g, ctx) => {
    if (g.kind !== "none" && !g.name)
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: "Informe o nome (ex.: Torre A, Rua 1)",
      });
    if (g.mode === "floors") {
      if (
        g.floorFrom !== undefined &&
        g.floorTo !== undefined &&
        g.floorTo < g.floorFrom
      )
        ctx.addIssue({
          code: "custom",
          path: ["floorTo"],
          message: "O último andar precisa ser maior que o primeiro",
        });
      if (g.floorFrom === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["floorFrom"],
          message: "Informe o primeiro andar",
        });
      if (g.floorTo === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["floorTo"],
          message: "Informe o último andar",
        });
      if (g.unitsPerFloor === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["unitsPerFloor"],
          message: "Informe quantas unidades por andar",
        });
    } else {
      if (g.from === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["from"],
          message: "Informe o número inicial",
        });
      if (g.to === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["to"],
          message: "Informe o número final",
        });
    }
    const n = intakeGroupUnits(g).length;
    if (n > MAX_BULK_UNITS)
      ctx.addIssue({
        code: "custom",
        path: ["unitsPerFloor"],
        message: `No máximo ${MAX_BULK_UNITS} unidades por grupo`,
      });
  });
export type IntakeGroup = z.input<typeof intakeGroupSchema>;

/** Unidades geradas por um grupo, com o mesmo cálculo do gerador em lote do cadastro (E2.1). */
export function intakeGroupUnits(
  g: Partial<IntakeGroup>,
): { code: string; floor: number | null }[] {
  if (g.mode === "floors") {
    if (
      g.floorFrom === undefined ||
      g.floorTo === undefined ||
      !g.unitsPerFloor
    )
      return [];
    if (Math.abs(g.floorTo - g.floorFrom) > 300 || g.unitsPerFloor > 40)
      return [];
    const base = {
      mode: "floors" as const,
      kind: "apartment" as const,
      digits: g.digits ?? 2,
    };
    const low = Math.min(g.floorFrom, g.floorTo);
    const top = Math.max(g.floorFrom, g.floorTo);
    if (
      !g.topFloorUnits ||
      g.topFloorUnits === g.unitsPerFloor ||
      g.topFloorUnits > 40 ||
      low === top
    ) {
      return generateUnitCodes({
        ...base,
        floorFrom: g.floorFrom,
        floorTo: g.floorTo,
        unitsPerFloor: g.unitsPerFloor,
      });
    }
    // Cobertura: o último andar tem outra quantidade de unidades.
    return [
      ...generateUnitCodes({
        ...base,
        floorFrom: low,
        floorTo: top - 1,
        unitsPerFloor: g.unitsPerFloor,
      }),
      ...generateUnitCodes({
        ...base,
        floorFrom: top,
        floorTo: top,
        unitsPerFloor: g.topFloorUnits,
      }),
    ];
  }
  if (g.mode === "sequence") {
    if (
      g.from === undefined ||
      g.to === undefined ||
      Math.abs(g.to - g.from) > 100000
    )
      return [];
    return generateUnitCodes({
      mode: "sequence",
      kind: "house",
      prefix: g.prefix ?? "",
      from: g.from,
      to: g.to,
      pad: g.pad ?? 0,
    });
  }
  return [];
}

/** Resumo de um grupo para o quadro da estrutura: andares, unidades por andar e total. */
export function intakeGroupSummary(g: Partial<IntakeGroup>): {
  floors: number | null;
  unitsPerFloor: number | null;
  units: number;
} {
  const units = intakeGroupUnits(g).length;
  if (
    g.mode === "floors" &&
    g.floorFrom !== undefined &&
    g.floorTo !== undefined
  ) {
    return {
      floors: Math.abs(g.floorTo - g.floorFrom) + 1,
      unitsPerFloor: g.unitsPerFloor ?? null,
      units,
    };
  }
  return { floors: null, unitsPerFloor: null, units };
}

/** Montagem rápida: descreve o condomínio em poucas perguntas e gera os grupos (que depois podem ser ajustados um a um). */
export interface QuickStructureInput {
  layout: "floors" | "sequence";
  count: number;
  groupKind: Exclude<IntakeGroupKind, "none">;
  naming: "letters" | "numbers";
  unitKind: (typeof UNIT_KINDS)[number];
  /** Prédios: andares com unidades (do 1º ao último) e unidades por andar. */
  floors?: number;
  unitsPerFloor?: number;
  groundFloorUnits?: boolean;
  /** Casas, lotes: unidades por rua ou quadra e se a numeração recomeça em cada uma. */
  unitsPerGroup?: number;
  continuousNumbering?: boolean;
  prefix?: string;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function groupName(
  kind: Exclude<IntakeGroupKind, "none">,
  naming: "letters" | "numbers",
  i: number,
): string {
  const tag =
    naming === "letters"
      ? i < 26
        ? LETTERS[i]!
        : `${LETTERS[Math.floor(i / 26) - 1]}${LETTERS[i % 26]}`
      : String(i + 1);
  return `${INTAKE_GROUP_KIND_LABELS[kind]} ${tag}`;
}

export function buildQuickStructure(q: QuickStructureInput): IntakeGroup[] {
  const count = Math.max(0, Math.min(100, Math.floor(q.count || 0)));
  const out: IntakeGroup[] = [];
  for (let i = 0; i < count; i++) {
    const name =
      count === 1 && q.layout === "floors" && q.groupKind === "tower"
        ? "Torre única"
        : groupName(q.groupKind, q.naming, i);
    if (q.layout === "floors") {
      out.push({
        kind: q.groupKind,
        name,
        unitKind: q.unitKind,
        mode: "floors",
        floorFrom: q.groundFloorUnits ? 0 : 1,
        floorTo: Math.max(1, q.floors ?? 1),
        unitsPerFloor: q.unitsPerFloor ?? 1,
        digits: 2,
        prefix: "",
      });
    } else {
      const n = Math.max(1, q.unitsPerGroup ?? 1);
      const from = q.continuousNumbering ? i * n + 1 : 1;
      out.push({
        kind: q.groupKind,
        name,
        unitKind: q.unitKind,
        mode: "sequence",
        from,
        to: from + n - 1,
        prefix: q.prefix ?? "",
        pad: 0,
      });
    }
  }
  return out;
}

/** Alertas da estrutura que não impedem o envio (ex.: total diferente do informado na convenção). */
export function intakeStructureWarnings(d: PropertyIntakeDraft): string[] {
  const w: string[] = [];
  const total = intakeTotalUnits(d.groups);
  const declared = d.profile?.declaredUnits;
  if (
    d.profile?.kind === "closed" &&
    d.profile.builtLots !== undefined &&
    total &&
    d.profile.builtLots > total
  )
    w.push(
      `Foram informados ${d.profile.builtLots} lotes com casa, mais que os ${total} lotes da lista.`,
    );
  if (declared && total && declared !== total)
    w.push(
      `A lista gerada tem ${total} unidades, mas foi informado um total de ${declared}. Confira andares e unidades por andar.`,
    );
  return w;
}

export function intakeTotalUnits(
  groups: readonly Partial<IntakeGroup>[] | undefined,
): number {
  return (groups ?? []).reduce((s, g) => s + intakeGroupUnits(g).length, 0);
}

export const intakeAmenitySchema = z
  .object({
    key: z.enum(AMENITY_KEYS, { error: "Escolha a área" }),
    name: optText(80),
    quantity: z
      .number()
      .int()
      .min(1, "Mínimo 1")
      .max(50, "Máximo 50")
      .default(1),
    capacity: optInt(1, 5000, "Capacidade"),
    hours: optText(80),
    bookable: z.boolean().default(false),
    notes: optText(300),
  })
  .superRefine((a, ctx) => {
    if (a.key === "other" && !a.name)
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: "Informe o nome da área",
      });
  });
export type IntakeAmenity = z.input<typeof intakeAmenitySchema>;

// ---------- Ficha completa (validada no envio) ----------
export const propertyIntakeDataSchema = z
  .object({
    identification: z.object({
      legalName: z
        .string()
        .trim()
        .min(3, "Informe o nome do condomínio como está no CNPJ")
        .max(200, "Máximo de 200 caracteres"),
      tradeName: optText(120),
      cnpj: cnpjSchema,
      email: z
        .string()
        .trim()
        .toLowerCase()
        .optional()
        .refine((v) => !v || EMAIL_RE.test(v), "E-mail inválido")
        .transform((v) => v || undefined),
      phone: z
        .string()
        .trim()
        .optional()
        .refine(
          (v) => !v || /^\d{10,11}$/.test(v.replace(/\D/g, "")),
          "Telefone com DDD",
        )
        .transform((v) => v || undefined),
      builtYear: optInt(1850, new Date().getFullYear() + 5, "Ano"),
      builder: optText(120),
    }),
    address: z.object({
      cep: cepSchema,
      street: z.string().trim().min(2, "Informe o logradouro").max(160),
      number: z.string().trim().min(1, "Informe o número (ou s/n)").max(20),
      complement: optText(120),
      neighborhood: optText(120),
      city: z.string().trim().min(2, "Informe a cidade").max(120),
      uf: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{2}$/, "UF com 2 letras"),
      reference: optText(200),
    }),
    profile: z.object({
      kind: z.enum(PROPERTY_KINDS, { error: "Escolha o tipo do condomínio" }),
      /** Vertical e horizontal: tem muro e portão com controle de entrada? (No fechado é sempre sim.) */
      gated: z.boolean().optional(),
      concierge: z.enum(CONCIERGE_KINDS, {
        error: "Escolha o tipo de portaria",
      }),
      totalAreaM2: optInt(1, 100000000, "Área total"),
      parkingSpots: optInt(0, 100000, "Vagas de garagem"),
      elevators: optInt(0, 500, "Elevadores"),
      visitorSpots: optInt(0, 10000, "Vagas de visitantes"),
      accesses: optInt(1, 20, "Entradas"),
      /** Total de unidades segundo a convenção; conferido com a lista gerada. */
      declaredUnits: optInt(1, 100000, "Total de unidades"),
      // Horizontal
      houseStyle: z.enum(HOUSE_STYLES).optional(),
      // Fechado
      builtLots: optInt(0, 100000, "Lotes com casa construída"),
      internalStreets: optInt(0, 500, "Ruas internas"),
      perimeterM: optInt(1, 1000000, "Perímetro do muro"),
      association: z.boolean().optional(),
      notes: optText(1000),
    }),
    groups: z
      .array(intakeGroupSchema)
      .min(1, "Descreva pelo menos um bloco, torre, rua ou o prédio único")
      .max(100, "Máximo de 100 grupos"),
    amenities: z.array(intakeAmenitySchema).max(60, "Máximo de 60 áreas"),
    infrastructure: z
      .array(z.enum(INFRA_KEYS))
      .max(INFRA_CATALOG.length)
      .default([]),
    syndic: z.object({
      name: z.string().trim().min(3, "Informe o nome completo").max(120),
      email: z
        .string()
        .trim()
        .toLowerCase()
        .regex(EMAIL_RE, "Informe um e-mail válido"),
      phone: phoneSchema,
      mandateEnd: z.iso
        .date("Informe a data")
        .refine(
          (d) => d > new Date().toISOString().slice(0, 10),
          "O mandato precisa terminar no futuro",
        ),
      isProfessional: z.boolean().default(false),
    }),
  })
  .superRefine((d, ctx) => {
    if (d.profile.kind !== "closed" && d.profile.gated === undefined)
      ctx.addIssue({
        code: "custom",
        path: ["profile", "gated"],
        message: "Informe se há muro e portão com controle de entrada",
      });
    const total = intakeTotalUnits(d.groups);
    if (total === 0)
      ctx.addIssue({
        code: "custom",
        path: ["groups"],
        message: "Nenhuma unidade gerada. Confira andares e números.",
      });
    if (total > INTAKE_MAX_UNITS)
      ctx.addIssue({
        code: "custom",
        path: ["groups"],
        message: `No máximo ${INTAKE_MAX_UNITS} unidades`,
      });
    const names = new Set<string>();
    d.groups.forEach((g, i) => {
      const key = `${g.kind}:${g.name.toLowerCase()}`;
      if (names.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["groups", i, "name"],
          message: "Nome repetido",
        });
      names.add(key);
    });
    if (d.groups.filter((g) => g.kind === "none").length > 1)
      ctx.addIssue({
        code: "custom",
        path: ["groups"],
        message: "Use “sem divisão” só uma vez",
      });
    const amen = new Set<string>();
    d.amenities.forEach((a, i) => {
      const key = (
        a.key === "other" ? (a.name ?? "") : amenityLabel(a.key)
      ).toLowerCase();
      if (amen.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["amenities", i, "key"],
          message: "Área repetida; use a quantidade",
        });
      amen.add(key);
    });
  });
export type PropertyIntakeData = z.output<typeof propertyIntakeDataSchema>;
export type PropertyIntakeDraft = {
  identification?: Partial<
    z.input<typeof propertyIntakeDataSchema>["identification"]
  >;
  address?: Partial<z.input<typeof propertyIntakeDataSchema>["address"]>;
  profile?: Partial<z.input<typeof propertyIntakeDataSchema>["profile"]>;
  groups?: Partial<IntakeGroup>[];
  amenities?: Partial<IntakeAmenity>[];
  infrastructure?: string[];
  syndic?: Partial<z.input<typeof propertyIntakeDataSchema>["syndic"]>;
};

/** Rascunho: só a forma geral e o tamanho; a validação completa é no envio. */
export const intakeDraftRequestSchema = z.object({
  data: z
    .record(z.string(), z.unknown())
    .refine(
      (d) => JSON.stringify(d).length <= 200_000,
      "Rascunho grande demais",
    )
    .refine(
      (d) =>
        Object.keys(d).every((k) =>
          [
            "identification",
            "address",
            "profile",
            "groups",
            "amenities",
            "infrastructure",
            "syndic",
          ].includes(k),
        ),
      "Seção desconhecida",
    ),
  step: z.number().int().min(0).max(20),
});
export type IntakeDraftRequest = z.infer<typeof intakeDraftRequestSchema>;

export const intakeSubmitRequestSchema = z.object({
  data: propertyIntakeDataSchema,
  acceptPrivacy: z.literal(true, {
    error: "É preciso aceitar a Política de Privacidade",
  }),
  declareTruth: z.literal(true, {
    error: "Confirme que as informações são verdadeiras",
  }),
  privacyVersion: z.literal(PRIVACY_VERSION, {
    error: "A política foi atualizada. Recarregue a página.",
  }),
});
export type IntakeSubmitRequest = z.input<typeof intakeSubmitRequestSchema>;

// ---------- Anexos ----------
export const INTAKE_FILE_KINDS = [
  "floor_plan",
  "sketch",
  "photo",
  "document",
] as const;
export type IntakeFileKind = (typeof INTAKE_FILE_KINDS)[number];
export const INTAKE_FILE_KIND_LABELS: Record<IntakeFileKind, string> = {
  floor_plan: "Planta baixa",
  sketch: "Croqui",
  photo: "Foto",
  document: "Documento",
};
export const INTAKE_FILE_MIMES = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} as const;
export type IntakeFileMime = keyof typeof INTAKE_FILE_MIMES;

/** Tipo real do arquivo pelos primeiros bytes (não confia na extensão nem no cabeçalho do navegador). */
export function sniffIntakeMime(head: Uint8Array): IntakeFileMime | null {
  const b = (i: number) => head[i] ?? -1;
  if (
    b(0) === 0x25 &&
    b(1) === 0x50 &&
    b(2) === 0x44 &&
    b(3) === 0x46 &&
    b(4) === 0x2d
  )
    return "application/pdf";
  if (
    b(0) === 0x89 &&
    b(1) === 0x50 &&
    b(2) === 0x4e &&
    b(3) === 0x47 &&
    b(4) === 0x0d &&
    b(5) === 0x0a &&
    b(6) === 0x1a &&
    b(7) === 0x0a
  )
    return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (
    b(0) === 0x52 &&
    b(1) === 0x49 &&
    b(2) === 0x46 &&
    b(3) === 0x46 &&
    b(8) === 0x57 &&
    b(9) === 0x45 &&
    b(10) === 0x42 &&
    b(11) === 0x50
  )
    return "image/webp";
  return null;
}

/** Nome de arquivo seguro para exibir e baixar. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return cleaned || "arquivo";
}

export interface IntakeFileView {
  id: string;
  kind: IntakeFileKind;
  name: string;
  mime: IntakeFileMime;
  sizeBytes: number;
  uploadedAt: string;
}

// ---------- Visões ----------
export type IntakeStatus =
  | "open"
  | "submitted"
  | "returned"
  | "approved"
  | "rejected"
  | "revoked";
export const INTAKE_STATUS_LABELS: Record<IntakeStatus | "expired", string> = {
  open: "Aguardando preenchimento",
  submitted: "Enviada para revisão",
  returned: "Devolvida para correção",
  approved: "Aprovada",
  rejected: "Recusada",
  revoked: "Link revogado",
  expired: "Link expirado",
};

/** O que a página pública recebe. */
export interface IntakePublicView {
  status: IntakeStatus;
  editable: boolean;
  expired: boolean;
  expiresAt: string;
  contactName: string | null;
  currentStep: number;
  data: PropertyIntakeDraft;
  lastSavedAt: string | null;
  submittedAt: string | null;
  reviewNote: string | null;
  files: IntakeFileView[];
  privacyVersion: string;
}

export const createIntakeRequestSchema = z.object({
  label: z
    .string()
    .trim()
    .min(2, "Dê um nome de referência (ex.: Residencial Jardins)")
    .max(120),
  contactName: optText(120),
  validDays: z
    .number()
    .int()
    .min(1, "Mínimo 1 dia")
    .max(INTAKE_MAX_DAYS, `Máximo ${INTAKE_MAX_DAYS} dias`)
    .default(INTAKE_DEFAULT_DAYS),
});
export type CreateIntakeRequest = z.input<typeof createIntakeRequestSchema>;

export interface CreateIntakeResponse {
  id: string;
  url: string;
  expiresAt: string;
}

export interface IntakeListItem {
  id: string;
  label: string;
  contactName: string | null;
  status: IntakeStatus;
  expired: boolean;
  expiresAt: string;
  createdAt: string;
  firstOpenedAt: string | null;
  lastSavedAt: string | null;
  submittedAt: string | null;
  /** Avanço do preenchimento, 0 a 100, pelas seções preenchidas. */
  progress: number;
  legalName: string | null;
  totalUnits: number;
  tenantId: string | null;
}

export interface IntakeDetail extends IntakeListItem {
  data: PropertyIntakeDraft;
  reviewNote: string | null;
  reviewedAt: string | null;
  files: IntakeFileView[];
  /** Erros da validação completa (vazio quando está pronta para aprovar). */
  issues: { path: string; message: string }[];
  /** Alertas que não impedem a aprovação (ex.: sem planta anexada). */
  warnings: string[];
}

export const intakeReturnRequestSchema = z.object({
  note: z
    .string()
    .trim()
    .min(5, "Explique o que precisa ser corrigido")
    .max(2000),
  extendDays: z
    .number()
    .int()
    .min(1)
    .max(INTAKE_MAX_DAYS)
    .default(INTAKE_DEFAULT_DAYS),
});
export const intakeRejectRequestSchema = z.object({
  reason: z.string().trim().min(5, "Informe o motivo").max(2000),
});

export interface ApproveIntakeResponse {
  tenantId: string;
  createdUnits: number;
  createdStructures: number;
  createdAreas: number;
  syndicInvite: { id: string; acceptUrl: string; expiresAt: string };
}

/** Seções da ficha, na ordem das etapas da tela pública. */
export const INTAKE_SECTIONS = [
  "identification",
  "address",
  "profile",
  "groups",
  "amenities",
  "files",
  "syndic",
  "review",
] as const;
export type IntakeSection = (typeof INTAKE_SECTIONS)[number];

/** Percentual preenchido (seções com o mínimo obrigatório). Usado no painel do superadmin e na tela pública. */
export function intakeProgress(
  d: PropertyIntakeDraft,
  fileCount: number,
): number {
  const s = propertyIntakeDataSchema.shape;
  const checks = [
    s.identification.safeParse(d.identification ?? {}).success,
    s.address.safeParse(d.address ?? {}).success,
    s.profile.safeParse(d.profile ?? {}).success,
    intakeTotalUnits(d.groups) > 0,
    (d.amenities?.length ?? 0) > 0 || (d.infrastructure?.length ?? 0) > 0,
    fileCount > 0,
    s.syndic.safeParse(d.syndic ?? {}).success,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}
