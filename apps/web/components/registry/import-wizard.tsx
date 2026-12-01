'use client';

import Link from 'next/link';
import { useId, useRef, useState, type DragEvent } from 'react';
import {
  IMPORT_COLUMNS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  IMPORT_MODE_LABELS,
  IMPORT_MODES,
  OCCUPANCY_LABELS,
  importErrorReportRows,
  importTemplateRows,
  parseCSV,
  toCSV,
  type ImportAction,
  type ImportMode,
  type ImportReport,
  type ImportRowResult,
} from '@s3c/contracts';
import { Alert, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

type Phase = 'idle' | 'reading' | 'validating' | 'preview' | 'importing' | 'done' | 'failed';
interface Table {
  fileName: string;
  header: string[];
  rows: string[][];
}

const STEPS = ['Arquivo', 'Validação', 'Prévia', 'Resultado'] as const;
const stepOf: Record<Phase, number> = { idle: 0, reading: 1, validating: 1, failed: 1, preview: 2, importing: 3, done: 3 };
const MODE_HELP: Record<ImportMode, string> = {
  all_or_nothing: 'Só grava se todas as linhas estiverem certas. Com qualquer erro, nada muda.',
  valid_only: 'Grava as linhas certas e deixa as com erro de fora, para corrigir e importar de novo.',
};
const ACTION_LABEL: Record<ImportAction, string> = { create: 'Nova', existing: 'Já existe', none: '—' };

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Célula do XLSX como texto no formato que a validação espera. */
function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(v.getUTCDate())}/${p(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  }
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  return String(v);
}

async function readTable(file: File): Promise<Table> {
  const name = file.name.toLowerCase();
  let matrix: string[][];
  if (name.endsWith('.csv')) {
    matrix = parseCSV(await file.text());
  } else if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser');
    const sheet = await readSheet(file);
    matrix = sheet.map((r) => r.map(cellText)).filter((r) => r.some((c) => c.trim() !== ''));
  } else {
    throw new Error('Use um arquivo .csv ou .xlsx');
  }
  const [header, ...rows] = matrix;
  if (!header) throw new Error('A planilha está vazia');
  if (rows.length > IMPORT_MAX_ROWS) throw new Error(`A planilha tem ${rows.length} linhas; o máximo é ${IMPORT_MAX_ROWS} por arquivo`);
  return { fileName: file.name, header: header.map((h) => h.trim()), rows };
}

export function ImportWizard() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTable] = useState<Table | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [mode, setMode] = useState<ImportMode>('all_or_nothing');
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const rulesId = useId();

  function reset() {
    setPhase('idle');
    setTable(null);
    setReport(null);
    setError(null);
    if (input.current) input.current.value = '';
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > IMPORT_MAX_BYTES) {
      setError('O arquivo passa de 5 MB. Divida a planilha em partes.');
      return setPhase('failed');
    }
    setPhase('reading');
    try {
      const t = await readTable(file);
      setTable(t);
      setPhase('validating');
      const r = await bff<ImportReport>('POST', 'registry/import/preview', { header: t.header, rows: t.rows, mode, fileName: t.fileName });
      if (!r.ok) throw new Error(r.error.message);
      setReport(r.data);
      setPhase(r.data.fileErrors.length ? 'failed' : 'preview');
      if (r.data.fileErrors.length) setError(r.data.fileErrors.join('. '));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Não foi possível ler o arquivo');
      setPhase('failed');
    }
  }

  async function onImport() {
    if (!table) return;
    setPhase('importing');
    setError(null);
    const r = await bff<ImportReport>('POST', 'registry/import', { header: table.header, rows: table.rows, mode, fileName: table.fileName });
    if (!r.ok) {
      setError(r.error.message);
      return setPhase('preview');
    }
    setReport(r.data);
    setPhase('done');
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void onFile(e.dataTransfer.files[0]);
  }

  const t = report?.totals;
  const errorRows = report?.rows.filter((r) => r.errors.length) ?? [];
  const blocked = mode === 'all_or_nothing' ? (t?.invalid ?? 0) > 0 : (t?.valid ?? 0) === 0;

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Etapas da importação">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={stepOf[phase] === i ? 'step' : undefined}
            className={`rounded-full border px-3 py-1 ${stepOf[phase] === i ? 'border-primary bg-primary text-white' : stepOf[phase] > i ? 'border-primary/40 text-primary' : 'border-ink-muted/30 text-ink-muted'}`}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {error && <Alert kind="error">{error}</Alert>}

      {(phase === 'idle' || phase === 'failed') && (
        <section aria-labelledby="passo-arquivo" className="space-y-4 rounded-xl border border-ink-muted/30 bg-surface p-4">
          <h2 id="passo-arquivo" className="text-lg font-semibold">
            Envie a planilha
          </h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonSecondary} onClick={() => download('modelo-cadastro.csv', new Blob([toCSV(importTemplateRows())], { type: 'text/csv;charset=utf-8' }))}>
              Baixar modelo CSV
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={async () => {
                const { default: writeXlsx } = await import('write-excel-file/browser');
                const data = importTemplateRows().map((r, i) => r.map((v) => ({ value: v, type: String, fontWeight: i === 0 ? ('bold' as const) : undefined })));
                download('modelo-cadastro.xlsx', await writeXlsx(data, { columns: IMPORT_COLUMNS.map(() => ({ width: 22 })) }).toBlob());
              }}
            >
              Baixar modelo Excel
            </button>
          </div>
          <label
            onDragOver={(e) => (e.preventDefault(), setDragging(true))}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center focus-within:ring-2 focus-within:ring-primary ${dragging ? 'border-primary bg-primary/5' : 'border-ink-muted/30'}`}
          >
            <span className="font-medium">Arraste o arquivo aqui ou toque para escolher</span>
            <span id={rulesId} className="text-sm text-ink-muted">
              .csv ou .xlsx, até 5 MB e {IMPORT_MAX_ROWS.toLocaleString('pt-BR')} linhas. A primeira linha é o cabeçalho.
            </span>
            <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-describedby={rulesId} className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Colunas aceitas</summary>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2">
              {IMPORT_COLUMNS.map((c) => (
                <div key={c.key}>
                  <dt className="font-medium">
                    {c.label}
                    {c.required && ' (obrigatória)'}
                  </dt>
                  <dd className="text-ink-muted">
                    {c.help} Ex.: {c.example}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </section>
      )}

      {(phase === 'reading' || phase === 'validating' || phase === 'importing') && (
        <div className="space-y-2 rounded-xl border border-ink-muted/30 bg-surface p-4" aria-live="polite">
          <p className="font-medium">{phase === 'reading' ? 'Lendo o arquivo…' : phase === 'validating' ? 'Conferindo cada linha…' : 'Gravando o cadastro…'}</p>
          <div role="progressbar" aria-label="Andamento" aria-valuetext="Em andamento" className="h-2 overflow-hidden rounded-full bg-ink-muted/20">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
          </div>
        </div>
      )}

      {report && t && (phase === 'preview' || phase === 'importing' || phase === 'done') && (
        <section aria-labelledby="passo-previa" className="space-y-4">
          <h2 id="passo-previa" className="text-lg font-semibold">
            {phase === 'done' ? (report.applied ? 'Importação concluída' : 'Nada foi gravado') : `Prévia de ${table?.fileName ?? 'arquivo'}`}
          </h2>

          {phase === 'done' && report.applied && (
            <Alert kind="success">
              {t.unitsCreated} unidades, {t.peopleCreated} pessoas e {t.occupanciesCreated} vínculos criados
              {t.structuresCreated ? `, além de ${t.structuresCreated} níveis de estrutura` : ''}.
              {t.invalid ? ` ${t.invalid} linhas com erro ficaram de fora.` : ''}
            </Alert>
          )}
          {phase === 'done' && !report.applied && <Alert kind="error">No modo “Tudo ou nada”, a planilha precisa estar sem erros. Corrija e envie de novo.</Alert>}

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Linhas', t.rows],
              ['Válidas', t.valid],
              ['Com erro', t.invalid],
              [phase === 'done' ? 'Unidades criadas' : 'Unidades novas', t.unitsCreated],
              ['Unidades já existentes', t.unitsExisting],
              [phase === 'done' ? 'Pessoas criadas' : 'Pessoas novas', t.peopleCreated],
              ['Pessoas já cadastradas', t.peopleExisting],
              [phase === 'done' ? 'Vínculos criados' : 'Vínculos novos', t.occupanciesCreated],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-ink-muted/30 bg-surface p-3">
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className={`text-2xl font-semibold ${label === 'Com erro' && Number(value) > 0 ? 'text-danger' : ''}`}>{value}</dd>
              </div>
            ))}
          </dl>

          {report.ignoredColumns.length > 0 && <Alert kind="info">Colunas ignoradas: {report.ignoredColumns.join(', ')}.</Alert>}
          {report.contractedUnits > 0 && report.activeUnits + (phase === 'done' ? 0 : t.unitsCreated) > report.contractedUnits && (
            <Alert kind="info">
              O condomínio ficará com {report.activeUnits + (phase === 'done' ? 0 : t.unitsCreated)} unidades ativas e o contrato prevê {report.contractedUnits}. A diferença entra no próximo ajuste do contrato.
            </Alert>
          )}

          {errorRows.length > 0 && <ErrorTable rows={errorRows} />}
          {phase !== 'done' && <ActionTable rows={report.rows.filter((r) => !r.errors.length).slice(0, 15)} total={t.valid} />}

          {phase !== 'done' && (
            <fieldset className="space-y-2 rounded-xl border border-ink-muted/30 bg-surface p-4">
              <legend className="px-1 font-medium">Como gravar</legend>
              {IMPORT_MODES.map((m) => (
                <label key={m} className="flex min-h-11 cursor-pointer items-start gap-3">
                  <input type="radio" name="modo" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 h-5 w-5 accent-primary" />
                  <span>
                    <span className="font-medium">{IMPORT_MODE_LABELS[m]}</span>
                    <span className="block text-sm text-ink-muted">{MODE_HELP[m]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="flex flex-wrap gap-2">
            {phase !== 'done' && (
              <button type="button" className={buttonPrimary} disabled={blocked || phase === 'importing'} onClick={onImport}>
                {mode === 'valid_only' ? `Importar ${t.valid} linhas válidas` : `Importar ${t.rows} linhas`}
              </button>
            )}
            {errorRows.length > 0 && (
              <button
                type="button"
                className={buttonSecondary}
                onClick={() => download('erros-importacao.csv', new Blob([toCSV(importErrorReportRows(report))], { type: 'text/csv;charset=utf-8' }))}
              >
                Baixar relatório de erros
              </button>
            )}
            <button type="button" className={buttonSecondary} onClick={reset}>
              {phase === 'done' ? 'Importar outra planilha' : 'Escolher outro arquivo'}
            </button>
            {phase === 'done' && (
              <Link href="/cadastro" className={buttonSecondary}>
                Ver cadastro
              </Link>
            )}
          </div>
          {phase !== 'done' && blocked && mode === 'all_or_nothing' && (
            <p className="text-sm text-ink-muted">Há linhas com erro. Corrija a planilha ou escolha “Importar só as válidas”.</p>
          )}
        </section>
      )}
    </div>
  );
}

function ErrorTable({ rows }: { rows: ImportRowResult[] }) {
  const label = (k: string) => IMPORT_COLUMNS.find((c) => c.key === k)?.label ?? 'Linha';
  const shown = rows.slice(0, 200);
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">
        Erros por linha <span className="text-sm font-normal text-ink-muted">({rows.length} linhas)</span>
      </h3>
      <div className="overflow-x-auto rounded-xl border border-ink-muted/30">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Linhas da planilha com erro, campo e motivo</caption>
          <thead className="bg-surface-muted text-xs uppercase text-ink-muted">
            <tr>
              <th scope="col" className="px-3 py-2">Linha</th>
              <th scope="col" className="px-3 py-2">Unidade</th>
              <th scope="col" className="px-3 py-2">Campo</th>
              <th scope="col" className="px-3 py-2">Problema</th>
            </tr>
          </thead>
          <tbody>
            {shown.flatMap((r) =>
              r.errors.map((e, i) => (
                <tr key={`${r.line}-${i}`} className="border-t border-ink-muted/30">
                  <td className="px-3 py-2 tabular-nums">{i === 0 ? r.line : ''}</td>
                  <td className="px-3 py-2">{i === 0 ? r.unitLabel || '—' : ''}</td>
                  <td className="px-3 py-2">{label(e.field)}</td>
                  <td className="px-3 py-2 text-danger">{e.message}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length && <p className="text-sm text-ink-muted">Mostrando 200 linhas. Baixe o relatório para ver todas.</p>}
    </div>
  );
}

function ActionTable({ rows, total }: { rows: ImportRowResult[]; total: number }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">
        Linhas válidas <span className="text-sm font-normal text-ink-muted">({rows.length < total ? `primeiras ${rows.length} de ${total}` : total})</span>
      </h3>
      <div className="overflow-x-auto rounded-xl border border-ink-muted/30">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">O que cada linha válida vai criar</caption>
          <thead className="bg-surface-muted text-xs uppercase text-ink-muted">
            <tr>
              <th scope="col" className="px-3 py-2">Linha</th>
              <th scope="col" className="px-3 py-2">Unidade</th>
              <th scope="col" className="px-3 py-2">Pessoa</th>
              <th scope="col" className="px-3 py-2">Vínculo</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line} className="border-t border-ink-muted/30">
                <td className="px-3 py-2 tabular-nums">{r.line}</td>
                <td className="px-3 py-2">
                  {r.unitLabel} <Badge action={r.unit} />
                </td>
                <td className="px-3 py-2">
                  {r.personName ? (
                    <>
                      {r.personName} <Badge action={r.person} />
                    </>
                  ) : (
                    <span className="text-ink-muted">Só a unidade</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.relation ? (
                    <>
                      {OCCUPANCY_LABELS[r.relation]}
                      {r.isFinancialResponsible && ' · responsável financeiro'} <Badge action={r.occupancy} />
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Badge({ action }: { action: ImportAction }) {
  if (action === 'none') return null;
  return (
    <span className={`ml-1 inline-block rounded border px-1.5 text-xs ${action === 'create' ? 'border-primary/40 text-primary' : 'border-ink-muted/30 text-ink-muted'}`}>
      {ACTION_LABEL[action]}
    </span>
  );
}
