import { describe, expect, it } from 'vitest';
import {
  importErrorReportRows,
  importRequestSchema,
  importTemplateRows,
  inferStructureKind,
  mapHeaders,
  parseCSV,
  parseDateBR,
  parseImportTable,
  splitStructurePath,
  toCSV,
} from './import.js';

const HEADER = ['Bloco', 'Apto', 'Tipo', 'Nome', 'CPF', 'Vínculo', 'Responsável financeiro'];

describe('leitura de CSV', () => {
  it('detecta ";" e lê aspas, BOM e CRLF', () => {
    const t = parseCSV('﻿a;b;c\r\n1;"x;y";"diz ""oi"""\r\n\r\n2;;\n');
    expect(t).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x;y', 'diz "oi"'],
      ['2', '', ''],
    ]);
  });
  it('detecta "," e quebra de linha dentro de aspas', () => {
    expect(parseCSV('a,b\n"linha 1\nlinha 2",z')).toEqual([
      ['a', 'b'],
      ['linha 1\nlinha 2', 'z'],
    ]);
  });
  it('toCSV volta ao mesmo conteúdo e neutraliza fórmulas', () => {
    const csv = toCSV([['=1+1', 'a;b'], ['ok', 'c"d']]);
    expect(parseCSV(csv)).toEqual([["'=1+1", 'a;b'], ['ok', 'c"d']]);
  });
  it('modelo tem uma coluna por campo e passa na validação', () => {
    const [h, ...rows] = importTemplateRows();
    const r = parseImportTable(h!, rows);
    expect(r.fileErrors).toEqual([]);
    expect(r.rows.flatMap((x) => x.errors)).toEqual([]);
  });
});

describe('cabeçalho', () => {
  it('aceita apelidos, sem acento e maiúsculas; aponta ausentes e ignoradas', () => {
    const m = mapHeaders(['BLOCO', 'Apartamento', 'Observação', 'E-mail']);
    expect(m.columns).toEqual(['estrutura', 'unidade', null, 'email']);
    expect(m.ignored).toEqual(['Observação']);
    expect(mapHeaders(['Nome']).missing).toEqual(['unidade']);
    expect(mapHeaders(['Unidade', 'Apto']).duplicated).toEqual(['unidade']);
  });
});

describe('valores', () => {
  it('datas brasileiras', () => {
    expect(parseDateBR('25/12/1980')).toBe('1980-12-25');
    expect(parseDateBR('2024-02-29')).toBe('2024-02-29');
    expect(parseDateBR('31/02/2024')).toBeNull();
  });
  it('caminho e tipo da estrutura', () => {
    expect(splitStructurePath(' Torre A /  Bloco 1 ')).toEqual(['Torre A', 'Bloco 1']);
    expect(inferStructureKind('Torre A')).toBe('tower');
    expect(inferStructureKind('Quadra 3')).toBe('court');
    expect(inferStructureKind('A')).toBe('block');
  });
});

describe('validação por linha', () => {
  it('normaliza tipos, vínculo e decimais sem float', () => {
    const r = parseImportTable(
      ['Unidade', 'Tipo', 'Área', 'Fração', 'Nome', 'CPF', 'Vínculo', 'Pagador', 'Início'],
      [['Casa 1', 'casa', '1.234,5', '0,5', 'Ana', '529.982.247-25', 'proprietária', 'sim', '01/03/2024']],
    ).rows[0]!;
    expect(r.errors).toEqual([]);
    expect(r.unit).toMatchObject({ kind: 'house', areaM2: '1234.5', idealFraction: '0.5' });
    expect(r).toMatchObject({ relation: 'owner', isFinancialResponsible: true, startsOn: '2024-03-01' });
    expect(r.person?.cpf).toBe('52998224725');
  });
  it('CPF numérico do Excel recupera zeros à esquerda', () => {
    const r = parseImportTable(['Unidade', 'Nome', 'CPF', 'Vínculo'], [['1', 'Ana', '1234567890', 'Morador']]).rows[0]!;
    expect(r.errors).toEqual([]);
    expect(r.person?.cpf).toBe('01234567890');
  });
  it('erros por campo, com o número da linha da planilha', () => {
    const r = parseImportTable(HEADER, [
      ['A', '', 'nave', 'Ana', '111.111.111-11', 'chefe', 'talvez'],
      ['A', '102', '', '', '529.982.247-25', '', ''],
      ['A', '103', '', 'Bia', '', 'Inquilina', 'Sim'],
    ]).rows;
    expect(r[0]!.line).toBe(2);
    expect(r[0]!.errors.map((e) => e.field).sort()).toEqual(['cpf', 'responsavel_financeiro', 'tipo_unidade', 'unidade', 'vinculo']);
    expect(r[1]!.errors).toEqual([{ field: 'nome', message: 'Informe o nome da pessoa' }]);
    expect(r[2]!.errors).toEqual([{ field: 'cpf', message: 'CPF é obrigatório para o responsável financeiro' }]);
  });
  it('regras entre linhas: um pagador por unidade, CPF com um nome só, vínculo repetido', () => {
    const r = parseImportTable(HEADER, [
      ['A', '101', '', 'Ana', '529.982.247-25', 'Proprietária', 'Sim'],
      ['a', '101', '', 'Bruno', '111.444.777-35', 'Proprietário', 'Sim'],
      ['A', '102', '', 'Outra Ana', '529.982.247-25', 'Proprietária', 'Não'],
      ['A', '101', '', 'Ana', '529.982.247-25', 'Proprietária', 'Não'],
      ['A', '101', 'Casa', '', '', '', ''],
    ]).rows;
    expect(r[1]!.errors[0]!.message).toContain('linha 2');
    expect(r[2]!.errors[0]).toMatchObject({ field: 'cpf' });
    expect(r[3]!.errors[0]).toMatchObject({ field: 'vinculo' });
    expect(r[4]!.errors[0]).toMatchObject({ field: 'tipo_unidade' });
  });
  it('erros de arquivo param a validação', () => {
    expect(parseImportTable(['Nome'], [['x']]).fileErrors[0]).toContain('Unidade');
    expect(parseImportTable(['Unidade'], []).fileErrors).toEqual(['A planilha não tem linhas de dados']);
  });
  it('relatório de erros em linhas', () => {
    const p = parseImportTable(HEADER, [['A', '', '', '', '', '', '']]);
    const rows = importErrorReportRows({ fileErrors: [], rows: p.rows.map((x) => ({ line: x.line, unitLabel: 'A', errors: x.errors }) as never) });
    expect(rows[1]).toEqual(['2', 'A', 'Unidade', 'Informe a unidade']);
  });
  it('limite de linhas no contrato da API', () => {
    const big = Array.from({ length: 5001 }, () => ['1']);
    expect(importRequestSchema.safeParse({ header: ['Unidade'], rows: big }).success).toBe(false);
    expect(importRequestSchema.parse({ header: ['Unidade'], rows: [['1']] }).mode).toBe('all_or_nothing');
  });
});
