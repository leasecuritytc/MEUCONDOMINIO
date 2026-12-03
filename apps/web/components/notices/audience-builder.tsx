'use client';

import {
  AUDIENCE_RELATIONS,
  AUDIENCE_RELATION_LABELS,
  AUDIENCE_ROLES,
  AUDIENCE_ROLE_LABELS,
  STAFF_FUNCTIONS,
  STAFF_FUNCTION_LABELS,
  type Audience,
  type AudienceRelation,
  type StaffFunction,
  type StructureNode,
} from '@s3c/contracts';
import { Checkbox } from '@/components/ui/field';

export interface AudienceState {
  all: boolean;
  structureIds: string[];
  relations: AudienceRelation[];
  functions: StaffFunction[];
  roles: (typeof AUDIENCE_ROLES)[number][];
}

export const emptyAudience: AudienceState = { all: true, structureIds: [], relations: [], functions: [], roles: [] };

export function toAudience(s: AudienceState): Audience[] {
  if (s.all) return [{ kind: 'all' }];
  const out: Audience[] = [];
  if (s.structureIds.length) out.push({ kind: 'structures', structureIds: s.structureIds });
  if (s.relations.length) out.push({ kind: 'occupancy', types: s.relations });
  if (s.functions.length) out.push({ kind: 'staff', functions: s.functions });
  if (s.roles.length) out.push({ kind: 'roles', roles: s.roles });
  return out;
}

export function fromAudience(list: Audience[]): AudienceState {
  const s: AudienceState = { all: false, structureIds: [], relations: [], functions: [], roles: [] };
  for (const a of list) {
    if (a.kind === 'all') s.all = true;
    if (a.kind === 'structures') s.structureIds.push(...a.structureIds);
    if (a.kind === 'occupancy') s.relations.push(...a.types);
    if (a.kind === 'staff') s.functions.push(...(a.functions ?? []));
    if (a.kind === 'roles') s.roles.push(...a.roles);
  }
  return list.length ? s : emptyAudience;
}

function flatten(nodes: StructureNode[], path: string[] = []): { id: string; label: string }[] {
  return nodes.flatMap((n) => [{ id: n.id, label: [...path, n.name].join(' › ') }, ...flatten(n.children, [...path, n.name])]);
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Construtor de público: "Todos" ou a união de estruturas, vínculos, colaboradores e funções. */
export function AudienceBuilder({
  value,
  onChange,
  structures,
  structureLabel,
  error,
}: {
  value: AudienceState;
  onChange: (v: AudienceState) => void;
  structures: StructureNode[];
  structureLabel: string;
  error?: string;
}) {
  const flat = flatten(structures);
  return (
    <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4" aria-describedby={error ? 'audiencia-erro' : undefined}>
      <legend className="px-1 font-semibold">Público</legend>
      <Checkbox label="Todos os moradores" checked={value.all} onChange={(e) => onChange({ ...value, all: e.target.checked })} />
      {!value.all && (
        <div className="space-y-5 border-t border-ink-muted/15 pt-4">
          <p className="text-sm text-ink-muted">Junte critérios: quem se encaixar em qualquer um recebe o aviso.</p>
          {flat.length > 0 && (
            <Group legend={`Por ${structureLabel.toLowerCase()}`}>
              {flat.map((s) => (
                <Checkbox key={s.id} label={s.label} checked={value.structureIds.includes(s.id)} onChange={() => onChange({ ...value, structureIds: toggle(value.structureIds, s.id) })} />
              ))}
            </Group>
          )}
          <Group legend="Por vínculo">
            {AUDIENCE_RELATIONS.map((r) => (
              <Checkbox key={r} label={AUDIENCE_RELATION_LABELS[r]} checked={value.relations.includes(r)} onChange={() => onChange({ ...value, relations: toggle(value.relations, r) })} />
            ))}
          </Group>
          <Group legend="Colaboradores por função">
            {STAFF_FUNCTIONS.map((f) => (
              <Checkbox key={f} label={STAFF_FUNCTION_LABELS[f]} checked={value.functions.includes(f)} onChange={() => onChange({ ...value, functions: toggle(value.functions, f) })} />
            ))}
          </Group>
          <Group legend="Gestão e conselho">
            {AUDIENCE_ROLES.map((r) => (
              <Checkbox key={r} label={AUDIENCE_ROLE_LABELS[r]} checked={value.roles.includes(r)} onChange={() => onChange({ ...value, roles: toggle(value.roles, r) })} />
            ))}
          </Group>
        </div>
      )}
      {error && (
        <p id="audiencia-erro" role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function Group({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="grid gap-x-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
