'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  MAX_STRUCTURE_DEPTH,
  STRUCTURE_KINDS,
  STRUCTURE_KIND_LABELS,
  UNIT_KINDS,
  UNIT_KIND_LABELS,
  endRecordSchema,
  generateUnitCodes,
  structureInputSchema,
  unitBulkSchema,
  type StructureNode,
  type UnitBulkInput,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { intOrUndef, strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { flattenStructures } from './labels';

type Mode = { type: 'create'; parent: StructureNode | null } | { type: 'rename'; node: StructureNode } | { type: 'end'; node: StructureNode } | null;

/** Árvore da estrutura (blocos, torres, ruas, quadras…) e gerador de unidades em lote (E2.1). */
export function StructureManager({ initial, subtype }: { initial: StructureNode[]; subtype: string }) {
  const [tree, setTree] = useState(initial);
  const [mode, setMode] = useState<Mode>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const horizontal = subtype === 'horizontal' || subtype === 'allotment';

  async function reload() {
    const r = await bff<StructureNode[]>('GET', 'registry/structures');
    if (r.ok) setTree(r.data);
  }

  function openMode(m: Mode) {
    setErrors({});
    setBanner(null);
    setMode(m);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const f = new FormData(e.currentTarget);
    let r;
    if (mode.type === 'end') {
      const v = validate(endRecordSchema, { reason: f.get('reason') });
      if (!v.ok) return setErrors(v.errors);
      r = await bff('POST', `registry/structures/${mode.node.id}/end`, v.data);
    } else {
      const v = validate(structureInputSchema, {
        parentId: mode.type === 'create' ? (mode.parent?.id ?? null) : mode.node.parentId,
        kind: f.get('kind'),
        name: f.get('name'),
        sortOrder: intOrUndef(f.get('sortOrder')),
      });
      if (!v.ok) return setErrors(v.errors);
      r = mode.type === 'create' ? await bff('POST', 'registry/structures', v.data) : await bff('PATCH', `registry/structures/${mode.node.id}`, v.data);
    }
    if (!r.ok) {
      setBanner(r.error.message);
      setErrors(r.error.fields ?? {});
      return;
    }
    setStatus(mode.type === 'create' ? 'Item criado.' : mode.type === 'rename' ? 'Item atualizado.' : 'Item encerrado.');
    setMode(null);
    await reload();
  }

  function Node({ n, depth }: { n: StructureNode; depth: number }) {
    return (
      <li>
        <div className="flex flex-wrap items-center justify-between gap-2 py-2">
          <p>
            <span className="text-xs text-ink-muted">{STRUCTURE_KIND_LABELS[n.kind]} · </span>
            <span className="font-medium">{n.name}</span>
            <span className="ml-2 text-xs text-ink-muted">{n.unitCount} unid.</span>
          </p>
          <div className="flex flex-wrap gap-1">
            {depth < MAX_STRUCTURE_DEPTH && (
              <button type="button" className={buttonSecondary} onClick={() => openMode({ type: 'create', parent: n })} aria-label={`Adicionar nível em ${n.name}`}>
                + Nível
              </button>
            )}
            <button type="button" className={buttonSecondary} onClick={() => openMode({ type: 'rename', node: n })} aria-label={`Editar ${n.name}`}>
              Editar
            </button>
            <button type="button" className={buttonSecondary} onClick={() => openMode({ type: 'end', node: n })} aria-label={`Encerrar ${n.name}`}>
              Encerrar
            </button>
          </div>
        </div>
        {n.children.length > 0 && (
          <ul className="ml-4 border-l border-ink-muted/20 pl-4">
            {n.children.map((c) => (
              <Node key={c.id} n={c} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const title = !mode ? '' : mode.type === 'create' ? (mode.parent ? `Novo nível em ${mode.parent.name}` : 'Novo item da estrutura') : mode.type === 'rename' ? `Editar ${mode.node.name}` : `Encerrar ${mode.node.name}`;
  const defaultKind = mode?.type === 'rename' ? mode.node.kind : mode?.type === 'create' && mode.parent ? 'floor' : horizontal ? 'street' : 'block';

  return (
    <div className="space-y-8">
      <div aria-live="polite">{status && <Alert kind="success">{status}</Alert>}</div>
      <section aria-labelledby="arvore" className="rounded-xl bg-surface p-4 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="arvore" className="text-lg font-semibold">
            Estrutura
          </h2>
          <button type="button" className={buttonPrimary} onClick={() => openMode({ type: 'create', parent: null })}>
            {horizontal ? 'Nova rua/quadra' : 'Novo bloco/torre'}
          </button>
        </div>
        {tree.length === 0 ? (
          <p className="text-sm text-ink-muted">Sem estrutura ainda. Unidades também podem ficar na raiz.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/10">
            {tree.map((n) => (
              <Node key={n.id} n={n} depth={1} />
            ))}
          </ul>
        )}
      </section>

      <BulkGenerator tree={tree} horizontal={horizontal} onDone={reload} />

      <Dialog open={mode !== null} title={title} onClose={() => setMode(null)}>
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          {mode?.type === 'end' ? (
            <>
              <p className="text-sm">O item sai da lista, mas continua no histórico. Só é possível encerrar itens sem unidades e sem níveis ativos.</p>
              <Field label="Motivo" name="reason" error={errors.reason} />
            </>
          ) : (
            <>
              <SelectField label="Tipo" name="kind" defaultValue={defaultKind} error={errors.kind}>
                {STRUCTURE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {STRUCTURE_KIND_LABELS[k]}
                  </option>
                ))}
              </SelectField>
              <Field label="Nome" name="name" defaultValue={mode?.type === 'rename' ? mode.node.name : ''} placeholder="A, 1, Rua das Flores…" error={errors.name} />
              <Field label="Ordem (opcional)" name="sortOrder" type="number" min={0} defaultValue={mode?.type === 'rename' ? mode.node.sortOrder : undefined} error={errors.sortOrder} />
            </>
          )}
          <button type="submit" className={`${buttonPrimary} w-full`}>
            {mode?.type === 'end' ? 'Encerrar' : 'Salvar'}
          </button>
        </form>
      </Dialog>
    </div>
  );
}

function BulkGenerator({ tree, horizontal, onDone }: { tree: StructureNode[]; horizontal: boolean; onDone: () => Promise<void> }) {
  const flat = useMemo(() => flattenStructures(tree), [tree]);
  const [mode, setMode] = useState<'floors' | 'sequence'>(horizontal ? 'sequence' : 'floors');
  const [input, setInput] = useState<Record<string, string>>({ floorFrom: '1', floorTo: '10', unitsPerFloor: '4', digits: '2', prefix: horizontal ? 'Casa ' : '', from: '1', to: '20', pad: '0' });
  const [structureId, setStructureId] = useState('');
  const [kind, setKind] = useState<string>(horizontal ? 'house' : 'apartment');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const payload = {
    mode,
    structureId: structureId || null,
    kind,
    ...(mode === 'floors'
      ? { floorFrom: Number(input.floorFrom), floorTo: Number(input.floorTo), unitsPerFloor: Number(input.unitsPerFloor), digits: Number(input.digits) }
      : { prefix: input.prefix ?? '', from: Number(input.from), to: Number(input.to), pad: Number(input.pad) }),
  };
  const parsed = unitBulkSchema.safeParse(payload);
  const preview = parsed.success ? generateUnitCodes(parsed.data as UnitBulkInput) : [];

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setInput({ ...input, [k]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const v = validate(unitBulkSchema, payload);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<{ created: number; skipped: string[]; activeUnits: number; contractedUnits: number }>('POST', 'registry/units/bulk', v.data);
    setBusy(false);
    if (!r.ok) return setResult({ kind: 'error', text: r.error.message });
    const over = r.data.activeUnits > r.data.contractedUnits ? ` Atenção: o condomínio tem ${r.data.activeUnits} unidades ativas e ${r.data.contractedUnits} contratadas.` : '';
    setResult({
      kind: 'success',
      text: `${r.data.created} unidade(s) criada(s).${r.data.skipped.length ? ` ${r.data.skipped.length} já existiam e foram mantidas.` : ''}${over}`,
    });
    await onDone();
  }

  return (
    <section aria-labelledby="lote" className="rounded-xl bg-surface p-4 sm:p-6">
      <h2 id="lote" className="mb-1 text-lg font-semibold">
        Gerar unidades em lote
      </h2>
      <p className="mb-4 text-sm text-ink-muted">Unidades que já existem no mesmo local são mantidas; dá para rodar de novo sem duplicar.</p>
      <form noValidate onSubmit={onSubmit} className="space-y-4">
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-2 text-sm font-medium">Modelo</legend>
          {(
            [
              ['floors', 'Andares × unidades por andar'],
              ['sequence', 'Sequência numerada (casas, lotes, salas)'],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="h-5 w-5 accent-primary" />
              {l}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Local" value={structureId} onChange={(e) => setStructureId(e.target.value)}>
            <option value="">Raiz (sem local)</option>
            {flat.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </SelectField>
          <SelectField label="Tipo de unidade" value={kind} onChange={(e) => setKind(e.target.value)}>
            {UNIT_KINDS.map((k) => (
              <option key={k} value={k}>
                {UNIT_KIND_LABELS[k]}
              </option>
            ))}
          </SelectField>
        </div>
        {mode === 'floors' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Do andar" type="number" value={input.floorFrom} onChange={set('floorFrom')} error={errors.floorFrom} />
            <Field label="Até o andar" type="number" value={input.floorTo} onChange={set('floorTo')} error={errors.floorTo} />
            <Field label="Unidades por andar" type="number" min={1} value={input.unitsPerFloor} onChange={set('unitsPerFloor')} error={errors.unitsPerFloor} />
            <Field label="Dígitos no andar" type="number" min={1} max={2} value={input.digits} onChange={set('digits')} error={errors.digits} hint="2 → 101; 1 → 11" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Prefixo" value={input.prefix} onChange={set('prefix')} error={errors.prefix} hint='Ex.: "Casa ", "Lote "' />
            <Field label="De" type="number" value={input.from} onChange={set('from')} error={errors.from} />
            <Field label="Até" type="number" value={input.to} onChange={set('to')} error={errors.to} />
            <Field label="Zeros à esquerda" type="number" min={0} max={5} value={input.pad} onChange={set('pad')} error={errors.pad} hint="2 → 01, 02…" />
          </div>
        )}
        <div className="rounded-lg bg-surface-muted p-3 text-sm" aria-live="polite">
          {preview.length ? (
            <>
              <strong>{preview.length}</strong> unidade(s): {preview.slice(0, 8).map((p) => p.code).join(', ')}
              {preview.length > 8 ? `, … ${preview[preview.length - 1]!.code}` : ''}
            </>
          ) : (
            'Confira os números para ver a prévia.'
          )}
        </div>
        {result && <Alert kind={result.kind}>{result.text}</Alert>}
        <button type="submit" disabled={busy || preview.length === 0} aria-busy={busy} className={buttonPrimary}>
          {busy ? 'Gerando…' : `Gerar ${preview.length || ''} unidade(s)`}
        </button>
      </form>
    </section>
  );
}
