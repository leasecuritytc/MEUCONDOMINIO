import { z } from 'zod';
import {
  MAX_STRUCTURE_DEPTH,
  OCCUPANCY_LABELS,
  OCCUPANCY_RELATIONS,
  STRUCTURE_KIND_LABELS,
  STRUCTURE_KINDS,
  UNIT_KIND_LABELS,
  UNIT_KINDS,
  personInputSchema,
  type OccupancyRelation,
  type PersonInput,
  type StructureKind,
  type UnitKind,
} from './registry.js';

/**
 * Importação de planilha do cadastro (M02, E2.4).
 * O navegador lê o arquivo (CSV ou XLSX) e envia só a tabela de textos; a API repete toda a
 * validação com as mesmas funções daqui e decide contra o banco. Funções puras, sem I/O.
 */

export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_COLUMNS = 40;

export const IMPORT_MODES = ['all_or_nothing', 'valid_only'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];
export const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  all_or_nothing: 'Tudo ou nada',
  valid_only: 'Importar só as válidas',
};

export type ImportColumnKey =
  | 'estrutura'
  | 'unidade'
  | 'tipo_unidade'
  | 'andar'
  | 'area_m2'
  | 'fracao_ideal'
  | 'nome'
  | 'cpf'
  | 'email'
  | 'telefone'
  | 'nascimento'
  | 'vinculo'
  | 'responsavel_financeiro'
  | 'inicio';

export interface ImportColumn {
  key: ImportColumnKey;
  label: string;
  required: boolean;
  /** Outros nomes de cabeçalho aceitos (comparados sem acento, maiúsculas ou espaços). */
  aliases: readonly string[];
  example: string;
  help: string;
}

export const IMPORT_COLUMNS: readonly ImportColumn[] = [
  { key: 'estrutura', label: 'Estrutura', required: false, aliases: ['bloco', 'torre', 'local', 'quadra'], example: 'Torre A / Bloco 1', help: 'Até 3 níveis separados por "/". Níveis que não existem são criados.' },
  { key: 'unidade', label: 'Unidade', required: true, aliases: ['apartamento', 'apto', 'casa', 'lote', 'numero', 'identificacao'], example: '101', help: 'Identificação da unidade dentro da estrutura (até 30 caracteres).' },
  { key: 'tipo_unidade', label: 'Tipo da unidade', required: false, aliases: ['tipo'], example: 'Apartamento', help: 'Apartamento, Casa, Lote, Sala comercial, Loja, Garagem ou Outro. Vazio: Apartamento.' },
  { key: 'andar', label: 'Andar', required: false, aliases: ['pavimento'], example: '1', help: 'Número inteiro (subsolo negativo).' },
  { key: 'area_m2', label: 'Área (m²)', required: false, aliases: ['area'], example: '54,30', help: 'Até 2 casas decimais.' },
  { key: 'fracao_ideal', label: 'Fração ideal', required: false, aliases: ['fracao'], example: '0,012345', help: 'Entre 0 e 1, até 8 casas decimais.' },
  { key: 'nome', label: 'Nome completo', required: false, aliases: ['nome_completo', 'morador', 'pessoa'], example: 'Maria da Silva', help: 'Vazio: a linha cadastra só a unidade.' },
  { key: 'cpf', label: 'CPF', required: false, aliases: ['documento'], example: '529.982.247-25', help: 'Obrigatório para o responsável financeiro. Guardado cifrado.' },
  { key: 'email', label: 'E-mail', required: false, aliases: ['e_mail'], example: 'maria@exemplo.com.br', help: 'Usado depois para o convite de acesso.' },
  { key: 'telefone', label: 'Telefone', required: false, aliases: ['celular', 'whatsapp', 'fone'], example: '(11) 98765-4321', help: 'Com DDD.' },
  { key: 'nascimento', label: 'Data de nascimento', required: false, aliases: ['data_nascimento', 'data_de_nascimento'], example: '25/12/1980', help: 'dd/mm/aaaa.' },
  { key: 'vinculo', label: 'Vínculo', required: false, aliases: ['relacao', 'tipo_vinculo', 'tipo_de_vinculo'], example: 'Proprietário', help: 'Proprietário, Inquilino, Dependente, Morador ou Funcionário. Obrigatório quando há nome.' },
  { key: 'responsavel_financeiro', label: 'Responsável financeiro', required: false, aliases: ['responsavel', 'pagador'], example: 'Sim', help: 'Sim ou Não. Um por unidade.' },
  { key: 'inicio', label: 'Início do vínculo', required: false, aliases: ['data_inicio', 'inicio_vinculo', 'desde'], example: '01/03/2024', help: 'dd/mm/aaaa. Vazio: hoje.' },
];

/** Minúsculas, sem acento e com "_" no lugar de espaços e símbolos. */
export function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_INDEX = new Map<string, ImportColumnKey>();
for (const c of IMPORT_COLUMNS) {
  for (const n of [c.key, c.label, ...c.aliases]) HEADER_INDEX.set(normalizeToken(n), c.key);
}

export interface HeaderMapping {
  /** Coluna da planilha → campo (null = ignorada). */
  columns: (ImportColumnKey | null)[];
  ignored: string[];
  missing: ImportColumnKey[];
  duplicated: ImportColumnKey[];
}

export function mapHeaders(header: readonly string[]): HeaderMapping {
  const seen = new Set<ImportColumnKey>();
  const duplicated: ImportColumnKey[] = [];
  const ignored: string[] = [];
  const columns = header.map((h) => {
    const key = HEADER_INDEX.get(normalizeToken(h)) ?? null;
    if (!key) {
      if (h.trim()) ignored.push(h.trim());
      return null;
    }
    if (seen.has(key)) {
      duplicated.push(key);
      return null;
    }
    seen.add(key);
    return key;
  });
  const missing = IMPORT_COLUMNS.filter((c) => c.required && !seen.has(c.key)).map((c) => c.key);
  return { columns, ignored, missing, duplicated };
}

// ---------- Leitura de CSV (RFC 4180, separador detectado) ----------

/** Detecta ";" (padrão do Excel em pt-BR), "," ou tabulação pela primeira linha. */
export function detectDelimiter(firstLine: string): ',' | ';' | '\t' {
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const candidates = [';', ',', '\t'] as const;
  return candidates.reduce((best, ch) => (count(ch) > count(best) ? ch : best), ';' as ',' | ';' | '\t');
}

/** Lê CSV em matriz de textos. Aceita BOM, CRLF, aspas e quebras de linha dentro de aspas. */
export function parseCSV(text: string, delimiter?: ',' | ';' | '\t'): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const sep = delimiter ?? detectDelimiter(src.slice(0, Math.max(0, src.search(/\r?\n/)) || src.length));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Gera CSV com ";" e BOM (abre direto no Excel em pt-BR). Protege contra injeção de fórmula. */
export function toCSV(rows: readonly (readonly string[])[]): string {
  const cell = (v: string) => {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

// ---------- Valores ----------

const UNIT_KIND_INDEX = new Map<string, UnitKind>();
for (const k of UNIT_KINDS) {
  UNIT_KIND_INDEX.set(k, k);
  UNIT_KIND_INDEX.set(normalizeToken(UNIT_KIND_LABELS[k]), k);
}
UNIT_KIND_INDEX.set('apto', 'apartment');
UNIT_KIND_INDEX.set('ap', 'apartment');
UNIT_KIND_INDEX.set('sala', 'commercial_room');

const RELATION_INDEX = new Map<string, OccupancyRelation>();
for (const r of OCCUPANCY_RELATIONS) {
  RELATION_INDEX.set(r, r);
  RELATION_INDEX.set(normalizeToken(OCCUPANCY_LABELS[r]), r);
}
for (const [alias, r] of [
  ['proprietario', 'owner'],
  ['proprietaria', 'owner'],
  ['dono', 'owner'],
  ['dona', 'owner'],
  ['condomino', 'owner'],
  ['inquilino', 'tenant'],
  ['inquilina', 'tenant'],
  ['locatario', 'tenant'],
  ['locataria', 'tenant'],
  ['morador', 'resident'],
  ['moradora', 'resident'],
  ['dependente', 'dependent'],
  ['funcionario', 'employee'],
  ['funcionaria', 'employee'],
  ['empregado', 'employee'],
  ['empregada', 'employee'],
] as const) {
  RELATION_INDEX.set(alias, r);
}

const STRUCTURE_KIND_INDEX = new Map<string, StructureKind>(STRUCTURE_KINDS.map((k) => [normalizeToken(STRUCTURE_KIND_LABELS[k]), k]));

/** Tipo do nível pela primeira palavra do nome ("Torre A" → torre). Sem correspondência: bloco. */
export function inferStructureKind(name: string): StructureKind {
  const first = normalizeToken(name).split('_')[0] ?? '';
  return STRUCTURE_KIND_INDEX.get(first) ?? 'block';
}

/** "Torre A / Bloco 1" → ["Torre A", "Bloco 1"]. Aceita "/", ">" e "›". */
export function splitStructurePath(value: string): string[] {
  return value
    .split(/\s*[/>›]\s*/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

/** dd/mm/aaaa, dd-mm-aaaa ou aaaa-mm-dd → aaaa-mm-dd (null se inválida). */
export function parseDateBR(value: string): string | null {
  const v = value.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (r) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v))) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1900 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Decimal em texto (sem float). Aceita "1.234,56" e "1234.56". */
function decimal(value: string, scale: number): string | null | undefined {
  let v = value.trim().replace(/\s/g, '');
  if (!v) return undefined;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  return new RegExp(`^\\d{1,9}(\\.\\d{1,${scale}})?$`).test(v) ? v : null;
}

function yesNo(value: string): boolean | null {
  const v = normalizeToken(value);
  if (['', 'nao', 'n', 'no', 'false', '0'].includes(v)) return false;
  if (['sim', 's', 'yes', 'y', 'true', '1', 'x'].includes(v)) return true;
  return null;
}

// ---------- Linhas ----------

export interface ImportIssue {
  field: ImportColumnKey | '_';
  message: string;
}

export interface ImportRowParsed {
  /** Linha na planilha (1 = cabeçalho). */
  line: number;
  structurePath: string[];
  unit: { code: string; kind: UnitKind; floor: number | null; areaM2: string | null; idealFraction: string | null };
  person: PersonInput | null;
  relation: OccupancyRelation | null;
  isFinancialResponsible: boolean;
  startsOn: string | null;
  errors: ImportIssue[];
}

/** Chave da unidade dentro do arquivo: caminho + código, sem diferença de maiúsculas. */
export function unitKey(path: readonly string[], code: string): string {
  return [...path, code].map((s) => s.toLowerCase()).join('\u0000');
}

export function personKey(p: PersonInput): string | null {
  if (p.cpf) return `cpf:${p.cpf}`;
  if (p.email) return `email:${p.email}`;
  return null;
}

function parseRow(line: number, get: (k: ImportColumnKey) => string): ImportRowParsed {
  const errors: ImportIssue[] = [];
  const err = (field: ImportIssue['field'], message: string) => errors.push({ field, message });

  const structurePath = splitStructurePath(get('estrutura'));
  if (structurePath.length > MAX_STRUCTURE_DEPTH) err('estrutura', `No máximo ${MAX_STRUCTURE_DEPTH} níveis`);
  if (structurePath.some((s) => s.length > 80)) err('estrutura', 'Cada nível tem no máximo 80 caracteres');

  const code = get('unidade').trim().replace(/\s+/g, ' ');
  if (!code) err('unidade', 'Informe a unidade');
  else if (code.length > 30) err('unidade', 'Máximo de 30 caracteres');

  const kindRaw = get('tipo_unidade');
  const kind = kindRaw.trim() ? UNIT_KIND_INDEX.get(normalizeToken(kindRaw)) : 'apartment';
  if (!kind) err('tipo_unidade', 'Tipo de unidade desconhecido');

  const floorRaw = get('andar').trim();
  let floor: number | null = null;
  if (floorRaw) {
    const n = /^[tT](erreo)?$/.test(normalizeToken(floorRaw)) ? 0 : Number(floorRaw);
    if (!Number.isInteger(n) || n < -10 || n > 300) err('andar', 'Andar inválido');
    else floor = n;
  }

  const area = decimal(get('area_m2'), 2);
  if (area === null || area === '0') err('area_m2', 'Área inválida');
  const fraction = decimal(get('fracao_ideal'), 8);
  if (fraction === null || (fraction !== undefined && (Number(fraction) <= 0 || Number(fraction) > 1))) err('fracao_ideal', 'Fração ideal inválida (entre 0 e 1)');

  const fullName = get('nome').trim().replace(/\s+/g, ' ');
  const personFields = (['cpf', 'email', 'telefone', 'nascimento', 'vinculo', 'responsavel_financeiro', 'inicio'] as const).filter((k) => get(k).trim());
  let person: PersonInput | null = null;
  let relation: OccupancyRelation | null = null;
  let isFinancialResponsible = false;
  let startsOn: string | null = null;

  if (!fullName && personFields.length) err('nome', 'Informe o nome da pessoa');
  if (fullName) {
    const birthRaw = get('nascimento').trim();
    const birthDate = birthRaw ? parseDateBR(birthRaw) : undefined;
    if (birthDate === null) err('nascimento', 'Data inválida (dd/mm/aaaa)');
    // Excel guarda CPF como número e perde zeros à esquerda: 1234567890 → 01234567890.
    const cpfRaw = get('cpf').trim();
    const parsed = personInputSchema.safeParse({
      fullName,
      cpf: /^\d{9,10}$/.test(cpfRaw) ? cpfRaw.padStart(11, '0') : cpfRaw,
      email: get('email'),
      phone: get('telefone'),
      birthDate: birthDate ?? undefined,
    });
    if (parsed.success) person = parsed.data;
    else {
      const map: Record<string, ImportColumnKey> = { fullName: 'nome', cpf: 'cpf', email: 'email', phone: 'telefone', birthDate: 'nascimento' };
      for (const i of parsed.error.issues) err(map[String(i.path[0])] ?? '_', i.message);
    }

    const relRaw = get('vinculo');
    if (!relRaw.trim()) err('vinculo', 'Informe o vínculo');
    else {
      relation = RELATION_INDEX.get(normalizeToken(relRaw)) ?? null;
      if (!relation) err('vinculo', 'Vínculo desconhecido');
    }

    const payer = yesNo(get('responsavel_financeiro'));
    if (payer === null) err('responsavel_financeiro', 'Use Sim ou Não');
    isFinancialResponsible = payer === true;
    if (isFinancialResponsible && !get('cpf').trim()) err('cpf', 'CPF é obrigatório para o responsável financeiro');
    if (isFinancialResponsible && relation === 'employee') err('responsavel_financeiro', 'Funcionário não pode ser responsável financeiro');

    const startRaw = get('inicio').trim();
    if (startRaw) {
      startsOn = parseDateBR(startRaw);
      if (!startsOn) err('inicio', 'Data inválida (dd/mm/aaaa)');
    }
  }

  return {
    line,
    structurePath,
    unit: { code, kind: kind ?? 'apartment', floor, areaM2: area ?? null, idealFraction: fraction ?? null },
    person,
    relation,
    isFinancialResponsible,
    startsOn,
    errors,
  };
}

export interface ParsedImport {
  mapping: HeaderMapping;
  fileErrors: string[];
  rows: ImportRowParsed[];
}

/**
 * Valida a tabela inteira sem banco: campos, cabeçalho e regras entre linhas
 * (um responsável financeiro por unidade, mesmo CPF com o mesmo nome, mesmo tipo da unidade).
 */
export function parseImportTable(header: readonly string[], body: readonly (readonly string[])[]): ParsedImport {
  const mapping = mapHeaders(header);
  const fileErrors: string[] = [];
  const label = (k: ImportColumnKey) => IMPORT_COLUMNS.find((c) => c.key === k)!.label;
  if (mapping.missing.length) fileErrors.push(`Coluna obrigatória ausente: ${mapping.missing.map(label).join(', ')}`);
  if (mapping.duplicated.length) fileErrors.push(`Coluna repetida: ${mapping.duplicated.map(label).join(', ')}`);
  if (body.length === 0) fileErrors.push('A planilha não tem linhas de dados');
  if (body.length > IMPORT_MAX_ROWS) fileErrors.push(`Máximo de ${IMPORT_MAX_ROWS} linhas por arquivo`);
  if (fileErrors.length) return { mapping, fileErrors, rows: [] };

  const index = new Map<ImportColumnKey, number>();
  mapping.columns.forEach((k, i) => k && index.set(k, i));
  const rows = body.map((cells, i) => parseRow(i + 2, (k) => (index.has(k) ? String(cells[index.get(k)!] ?? '') : '')));

  const units = new Map<string, ImportRowParsed>();
  const payers = new Map<string, ImportRowParsed>();
  const names = new Map<string, ImportRowParsed>();
  const links = new Map<string, ImportRowParsed>();
  for (const r of rows) {
    if (!r.unit.code) continue;
    const uk = unitKey(r.structurePath, r.unit.code);
    const first = units.get(uk);
    if (!first) units.set(uk, r);
    else if (first.unit.kind !== r.unit.kind) r.errors.push({ field: 'tipo_unidade', message: `Tipo diferente do informado na linha ${first.line}` });

    if (r.person) {
      const pk = personKey(r.person);
      if (pk) {
        const other = names.get(pk);
        if (!other) names.set(pk, r);
        else if (other.person!.fullName.toLowerCase() !== r.person.fullName.toLowerCase()) {
          r.errors.push({ field: pk.startsWith('cpf') ? 'cpf' : 'email', message: `Mesmo ${pk.startsWith('cpf') ? 'CPF' : 'e-mail'} com outro nome na linha ${other.line}` });
        }
      }
      const lk = `${uk}\u0001${pk ?? `nome:${r.person.fullName.toLowerCase()}`}\u0001${r.relation}`;
      const dup = links.get(lk);
      if (dup) r.errors.push({ field: 'vinculo', message: `Vínculo repetido (linha ${dup.line})` });
      else links.set(lk, r);
    }
    if (r.isFinancialResponsible) {
      const other = payers.get(uk);
      if (other) {
        r.errors.push({ field: 'responsavel_financeiro', message: `A unidade já tem responsável financeiro na linha ${other.line}` });
      } else payers.set(uk, r);
    }
  }
  return { mapping, fileErrors, rows };
}

// ---------- Contrato da API ----------

const cellText = z.string().max(500, 'Célula com mais de 500 caracteres');
export const importRequestSchema = z.object({
  header: z.array(z.string().max(80)).min(1).max(IMPORT_MAX_COLUMNS),
  rows: z.array(z.array(cellText).max(IMPORT_MAX_COLUMNS)).min(1, 'A planilha não tem linhas de dados').max(IMPORT_MAX_ROWS, `Máximo de ${IMPORT_MAX_ROWS} linhas por arquivo`),
  mode: z.enum(IMPORT_MODES).default('all_or_nothing'),
  fileName: z.string().trim().max(200).optional(),
});
export type ImportRequest = z.infer<typeof importRequestSchema>;

export type ImportAction = 'create' | 'existing' | 'none';

export interface ImportRowResult {
  line: number;
  unitLabel: string;
  personName: string | null;
  relation: OccupancyRelation | null;
  isFinancialResponsible: boolean;
  structure: ImportAction;
  unit: ImportAction;
  person: ImportAction;
  occupancy: ImportAction;
  errors: ImportIssue[];
}

export interface ImportTotals {
  rows: number;
  valid: number;
  invalid: number;
  structuresCreated: number;
  unitsCreated: number;
  unitsExisting: number;
  peopleCreated: number;
  peopleExisting: number;
  occupanciesCreated: number;
  occupanciesExisting: number;
}

export interface ImportReport {
  mode: ImportMode;
  /** true quando a gravação aconteceu (nunca na prévia). */
  applied: boolean;
  fileErrors: string[];
  ignoredColumns: string[];
  totals: ImportTotals;
  rows: ImportRowResult[];
  activeUnits: number;
  contractedUnits: number;
}

/** Linhas do modelo de planilha (cabeçalho + exemplos). */
export function importTemplateRows(): string[][] {
  return [
    IMPORT_COLUMNS.map((c) => c.label),
    ['Torre A', '101', 'Apartamento', '1', '54,30', '0,012345', 'Maria da Silva', '529.982.247-25', 'maria@exemplo.com.br', '(11) 98765-4321', '25/12/1980', 'Proprietário', 'Sim', '01/03/2024'],
    ['Torre A', '101', 'Apartamento', '1', '', '', 'João da Silva', '', '', '', '10/05/2012', 'Dependente', 'Não', ''],
    ['Torre A', '102', 'Apartamento', '1', '54,30', '0,012345', '', '', '', '', '', '', '', ''],
  ];
}

/** Relatório de erros para baixar (CSV): uma linha por problema. */
export function importErrorReportRows(report: Pick<ImportReport, 'rows' | 'fileErrors'>): string[][] {
  const label = (k: ImportIssue['field']) => (k === '_' ? '' : IMPORT_COLUMNS.find((c) => c.key === k)?.label ?? k);
  const out: string[][] = [['Linha', 'Unidade', 'Campo', 'Problema']];
  for (const e of report.fileErrors) out.push(['', '', '', e]);
  for (const r of report.rows) for (const e of r.errors) out.push([String(r.line), r.unitLabel, label(e.field), e.message]);
  return out;
}
