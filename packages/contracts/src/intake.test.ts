import { describe, expect, it } from "vitest";
import {
  buildQuickStructure,
  intakeGroupSummary,
  intakeStructureWarnings,
  intakeGroupUnits,
  intakeProgress,
  intakeSubmitRequestSchema,
  intakeTotalUnits,
  propertyIntakeDataSchema,
  safeFileName,
  sniffIntakeMime,
  type PropertyIntakeDraft,
} from "./intake.js";
import { PRIVACY_VERSION } from "./invitations.js";

const future = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);

const valid = {
  identification: {
    legalName: "Condomínio Residencial Jardins",
    cnpj: "11.222.333/0001-81",
  },
  address: {
    cep: "01310-100",
    street: "Av. Paulista",
    number: "1000",
    city: "São Paulo",
    uf: "sp",
  },
  profile: { kind: "vertical", gated: true, concierge: "own_staff" },
  groups: [
    {
      kind: "tower",
      name: "Torre A",
      unitKind: "apartment",
      mode: "floors",
      floorFrom: 1,
      floorTo: 10,
      unitsPerFloor: 4,
    },
    {
      kind: "tower",
      name: "Torre B",
      unitKind: "apartment",
      mode: "floors",
      floorFrom: 1,
      floorTo: 5,
      unitsPerFloor: 2,
      digits: 2,
    },
  ],
  amenities: [
    { key: "pool_adult", quantity: 1, hours: "8h às 22h" },
    { key: "other", name: "Horta comunitária" },
  ],
  infrastructure: ["cctv", "elevators"],
  syndic: {
    name: "Maria Souza",
    email: "Maria@Exemplo.com",
    phone: "(11) 91234-5678",
    mandateEnd: future,
  },
};

describe("ficha do imóvel", () => {
  it("aceita a ficha completa e normaliza campos", () => {
    const r = propertyIntakeDataSchema.parse(valid);
    expect(r.address.uf).toBe("SP");
    expect(r.syndic.email).toBe("maria@exemplo.com");
    expect(r.amenities[0]).toMatchObject({ quantity: 1, bookable: false });
    expect(intakeTotalUnits(r.groups)).toBe(50);
  });

  it("gera unidades por andar e por sequência como o gerador do cadastro", () => {
    expect(
      intakeGroupUnits({
        mode: "floors",
        floorFrom: 1,
        floorTo: 2,
        unitsPerFloor: 2,
      }).map((u) => u.code),
    ).toEqual(["101", "102", "201", "202"]);
    expect(
      intakeGroupUnits({
        mode: "sequence",
        prefix: "Casa ",
        from: 1,
        to: 3,
        pad: 2,
      }).map((u) => u.code),
    ).toEqual(["Casa 01", "Casa 02", "Casa 03"]);
    expect(intakeGroupUnits({ mode: "floors", floorFrom: 1 })).toEqual([]);
  });

  it("recusa CNPJ inválido, grupo sem nome e áreas repetidas", () => {
    const r = propertyIntakeDataSchema.safeParse({
      ...valid,
      identification: { legalName: "X Y Z", cnpj: "11.111.111/1111-11" },
      groups: [
        {
          kind: "block",
          name: "",
          unitKind: "apartment",
          mode: "floors",
          floorFrom: 1,
          floorTo: 2,
          unitsPerFloor: 2,
        },
      ],
      amenities: [{ key: "gym" }, { key: "gym" }],
    });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(
      expect.arrayContaining([
        "identification.cnpj",
        "groups.0.name",
        "amenities.1.key",
      ]),
    );
  });

  it("“outra área” exige nome; prédio único dispensa nome do grupo", () => {
    const r = propertyIntakeDataSchema.safeParse({
      ...valid,
      groups: [
        {
          kind: "none",
          unitKind: "apartment",
          mode: "floors",
          floorFrom: 1,
          floorTo: 3,
          unitsPerFloor: 1,
        },
      ],
      amenities: [{ key: "other" }],
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path.join("."))).toEqual([
      "amenities.0.name",
    ]);
  });

  it("envio exige aceite de privacidade, declaração e versão atual", () => {
    expect(
      intakeSubmitRequestSchema.safeParse({
        data: valid,
        acceptPrivacy: true,
        declareTruth: true,
        privacyVersion: PRIVACY_VERSION,
      }).success,
    ).toBe(true);
    expect(
      intakeSubmitRequestSchema.safeParse({
        data: valid,
        acceptPrivacy: true,
        declareTruth: false,
        privacyVersion: PRIVACY_VERSION,
      }).success,
    ).toBe(false);
    expect(
      intakeSubmitRequestSchema.safeParse({
        data: valid,
        acceptPrivacy: true,
        declareTruth: true,
        privacyVersion: "0.0.1",
      }).success,
    ).toBe(false);
  });

  it("progresso conta as seções preenchidas", () => {
    expect(intakeProgress({}, 0)).toBe(0);
    expect(intakeProgress(valid as PropertyIntakeDraft, 1)).toBe(100);
    expect(intakeProgress({ identification: valid.identification }, 0)).toBe(
      14,
    );
  });

  it("reconhece o tipo real do arquivo pelos primeiros bytes", () => {
    const bytes = (...b: number[]) =>
      new Uint8Array([...b, ...new Array(16).fill(0)]);
    expect(sniffIntakeMime(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe(
      "application/pdf",
    );
    expect(
      sniffIntakeMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    ).toBe("image/png");
    expect(sniffIntakeMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(
      sniffIntakeMime(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50,
        ]),
      ),
    ).toBe("image/webp");
    expect(sniffIntakeMime(bytes(0x4d, 0x5a))).toBeNull(); // executável
    expect(
      sniffIntakeMime(new TextEncoder().encode("<svg onload=alert(1)>")),
    ).toBeNull();
  });

  it("limpa nomes de arquivo", () => {
    expect(safeFileName("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(safeFileName('planta "torre".pdf')).toBe("planta _torre_.pdf");
    expect(safeFileName("   ")).toBe("arquivo");
  });

  it("cobertura: o último andar usa outra quantidade de unidades", () => {
    const g = {
      mode: "floors" as const,
      floorFrom: 1,
      floorTo: 3,
      unitsPerFloor: 4,
      topFloorUnits: 2,
    };
    expect(intakeGroupUnits(g).map((u) => u.code)).toEqual([
      "101",
      "102",
      "103",
      "104",
      "201",
      "202",
      "203",
      "204",
      "301",
      "302",
    ]);
    expect(intakeGroupSummary(g)).toEqual({
      floors: 3,
      unitsPerFloor: 4,
      units: 10,
    });
  });

  it("montagem rápida gera blocos iguais que depois podem ser ajustados", () => {
    const v = buildQuickStructure({
      layout: "floors",
      count: 3,
      groupKind: "block",
      naming: "letters",
      unitKind: "apartment",
      floors: 8,
      unitsPerFloor: 4,
    });
    expect(v.map((g) => g.name)).toEqual(["Bloco A", "Bloco B", "Bloco C"]);
    expect(intakeTotalUnits(v)).toBe(96);
    const t = buildQuickStructure({
      layout: "floors",
      count: 1,
      groupKind: "tower",
      naming: "letters",
      unitKind: "apartment",
      floors: 2,
      unitsPerFloor: 2,
      groundFloorUnits: true,
    });
    expect(intakeGroupUnits(t[0]!).map((u) => u.code)).toEqual([
      "T01",
      "T02",
      "101",
      "102",
      "201",
      "202",
    ]);
    const h = buildQuickStructure({
      layout: "sequence",
      count: 2,
      groupKind: "street",
      naming: "numbers",
      unitKind: "house",
      unitsPerGroup: 10,
      continuousNumbering: true,
    });
    expect(h.map((g) => [g.name, g.from, g.to])).toEqual([
      ["Rua 1", 1, 10],
      ["Rua 2", 11, 20],
    ]);
  });

  it("avisa quando o total gerado difere do total informado", () => {
    expect(
      intakeStructureWarnings({
        profile: { declaredUnits: 50 },
        groups: valid.groups as never,
      }),
    ).toEqual([]);
    expect(
      intakeStructureWarnings({
        profile: { declaredUnits: 48 },
        groups: valid.groups as never,
      })[0],
    ).toMatch(/50 unidades/);
  });

  it("último andar menor que o primeiro é recusado", () => {
    const r = propertyIntakeDataSchema.safeParse({
      ...valid,
      groups: [
        {
          kind: "tower",
          name: "T",
          unitKind: "apartment",
          mode: "floors",
          floorFrom: 10,
          floorTo: 2,
          unitsPerFloor: 2,
        },
      ],
    });
    expect(r.error?.issues.map((i) => i.path.join("."))).toContain(
      "groups.0.floorTo",
    );
  });
});
