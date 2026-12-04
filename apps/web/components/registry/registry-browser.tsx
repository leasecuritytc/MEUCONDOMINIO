'use client';

import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import { UNIT_KINDS, UNIT_KIND_LABELS, newWord, pluralize, unitInputSchema, type Labels, type StructureNode, type UnitListItem } from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { intOrUndef, strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { flattenStructures } from './labels';

export function RegistryBrowser({
  structures,
  initialUnits,
  canWrite,
  labels,
  residents = true,
  onlyWithoutPayer = false,
  canUpdateProfile = false,
}: {
  structures: StructureNode[];
  initialUnits: UnitListItem[];
  canWrite: boolean;
  labels: Labels;
  residents?: boolean;
  onlyWithoutPayer?: boolean;
  canUpdateProfile?: boolean;
}) {
  const unitWord = labels.unit.toLowerCase();
  const unitsWord = pluralize(labels.unit);
  const feminine = newWord(labels.unit) === 'Nova';
  const flat = useMemo(() => flattenStructures(structures), [structures]);
  const [units, setUnits] = useState(initialUnits);
  const [filter, setFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const visible = units.filter(
    (u) => (!filter || u.structureId === filter) && (!onlyWithoutPayer || (u.active && !u.financialResponsible)) && (!search || u.code.toLowerCase().includes(search.toLowerCase()) || u.financialResponsible?.toLowerCase().includes(search.toLowerCase())),
  );
  const totals = { units: units.length, occupied: units.filter((u) => u.residents > 0).length, vehicles: units.reduce((s, u) => s + u.vehicles, 0) };

  async function reload() {
    const r = await bff<UnitListItem[]>('GET', 'registry/units');
    if (r.ok) setUnits(r.data);
  }

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(unitInputSchema, {
      structureId: strOrUndef(f.get('structureId')) ?? null,
      code: f.get('code'),
      kind: f.get('kind'),
      floor: intOrUndef(f.get('floor')) ?? null,
      areaM2: strOrUndef(f.get('areaM2')) ?? null,
      parkingSpots: intOrUndef(f.get('parkingSpots')) ?? 0,
    });
    if (!v.ok) return setErrors(v.errors);
    setSaving(true);
    const r = await bff<{ id: string }>('POST', 'registry/units', v.data);
    setSaving(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      setBanner(r.error.message);
      return;
    }
    setOpen(false);
    await reload();
  }

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-3 gap-3">
        {[
          [unitsWord, totals.units],
          ...(residents ? [['Com moradores', totals.occupied]] : []),
          ['Veículos', totals.vehicles],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-surface p-4">
            <dt className="text-xs text-ink-muted">{k}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-64">
          <label htmlFor="filtro-estrutura" className="mb-1 block text-sm font-medium">
            Local
          </label>
          <select id="filtro-estrutura" value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputClass} border-ink-muted/30`}>
            <option value="">Todos</option>
            {flat.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label htmlFor="busca-unidade" className="mb-1 block text-sm font-medium">
            Buscar {unitWord}{residents ? ' ou responsável' : ''}
          </label>
          <input id="busca-unidade" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} border-ink-muted/30`} />
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Link href="/cadastro/estrutura" className={buttonSecondary}>
              Estrutura e lote
            </Link>
            <Link href="/cadastro/importar" className={buttonSecondary}>
              Importar planilha
            </Link>
            {residents && (
              <Link href="/cadastro/moradores" className={buttonSecondary}>
                Link dos moradores
              </Link>
            )}
            <button type="button" className={buttonPrimary} onClick={() => (setErrors({}), setBanner(null), setOpen(true))}>
              {feminine ? 'Nova' : 'Novo'} {unitWord}
            </button>
            <Link href="/cadastro/painel" className={buttonSecondary}>
              Painel
            </Link>
            <Link href="/cadastro/perfil" className={buttonSecondary}>
              {canUpdateProfile ? 'Perfil e nomes' : 'Perfil'}
            </Link>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl bg-surface p-6 text-sm text-ink-muted">
          {units.length === 0 ? `Nenhum${feminine ? 'a' : ''} ${unitWord} cadastrad${feminine ? 'a' : 'o'}. Comece pela estrutura e pelo gerador em lote.` : `Nenhum${feminine ? 'a' : ''} ${unitWord} encontrad${feminine ? 'a' : 'o'} com esses filtros.`}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-surface">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">{unitsWord} do condomínio</caption>
            <thead className="border-b border-ink-muted/15 text-ink-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">{labels.unit}</th>
                <th scope="col" className="p-3 font-medium">Local</th>
                <th scope="col" className="p-3 font-medium">Moradores</th>
                <th scope="col" className="p-3 font-medium">Veículos</th>
                <th scope="col" className="p-3 font-medium">Responsável financeiro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-muted/10">
              {visible.map((u) => (
                <tr key={u.id} className="hover:bg-surface-muted">
                  <td className="p-3">
                    <Link href={`/cadastro/unidades/${u.id}`} className="font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      {u.code}
                    </Link>
                    <span className="ml-2 text-xs text-ink-muted">{UNIT_KIND_LABELS[u.kind]}</span>
                  </td>
                  <td className="p-3">{u.structurePath || '—'}</td>
                  <td className="p-3 tabular-nums">{u.residents}</td>
                  <td className="p-3 tabular-nums">{u.vehicles}</td>
                  <td className="p-3">{u.financialResponsible ?? <span className="text-warning">Não definido</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} title={`${feminine ? 'Nova' : 'Novo'} ${unitWord}`} onClose={() => setOpen(false)}>
        <form noValidate onSubmit={onCreate} className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          <SelectField label="Local" name="structureId" defaultValue={filter} error={errors.structureId}>
            <option value="">Sem local (raiz)</option>
            {flat.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Identificação" name="code" placeholder="101 ou Casa 12" error={errors.code} />
            <SelectField label="Tipo" name="kind" defaultValue="apartment" error={errors.kind}>
              {UNIT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {UNIT_KIND_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <Field label="Andar (opcional)" name="floor" type="number" inputMode="numeric" error={errors.floor} />
            <Field label="Área m² (opcional)" name="areaM2" inputMode="decimal" error={errors.areaM2} />
            <Field label="Vagas" name="parkingSpots" type="number" min={0} defaultValue={0} error={errors.parkingSpots} />
          </div>
          <button type="submit" disabled={saving} aria-busy={saving} className={`${buttonPrimary} w-full`}>
            {saving ? 'Salvando…' : `Salvar ${unitWord}`}
          </button>
        </form>
      </Dialog>
    </div>
  );
}
