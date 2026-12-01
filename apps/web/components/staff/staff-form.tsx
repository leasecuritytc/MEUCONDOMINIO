'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  STAFF_FUNCTIONS,
  STAFF_FUNCTION_LABELS,
  STAFF_SCOPES,
  STAFF_SCOPE_LABELS,
  staffInputSchema,
  staffUpdateSchema,
  type AccessWindow,
  type EmploymentType,
  type PersonSummary,
  type ServiceCompanyView,
  type StaffDetail,
  type StaffScope,
  type UnitListItem,
} from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { DEFAULT_WINDOW, WindowEditor } from './window-editor';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <legend className="px-1 text-base font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

const todayLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** Cadastro (pessoa + vínculo) ou edição do vínculo de um colaborador. */
export function StaffForm({
  companies,
  units,
  initial,
  defaultScope = 'tenant_staff',
  onSaved,
}: {
  companies: ServiceCompanyView[];
  units: UnitListItem[];
  initial?: StaffDetail;
  defaultScope?: StaffScope;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const editing = Boolean(initial);
  const [scope, setScope] = useState<StaffScope>(initial?.scope ?? defaultScope);
  const [employment, setEmployment] = useState<EmploymentType>(initial?.employmentType ?? 'clt');
  const [windows, setWindows] = useState<AccessWindow[]>(initial?.accessWindows ?? [DEFAULT_WINDOW]);
  const [personMode, setPersonMode] = useState<'new' | 'existing'>('new');
  const [found, setFound] = useState<PersonSummary[]>([]);
  const [personId, setPersonId] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function search(term: string) {
    if (term.trim().length < 3) return setFound([]);
    const r = await bff<PersonSummary[]>('GET', `registry/people?q=${encodeURIComponent(term)}`);
    if (r.ok) setFound(r.data);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBanner(null);
    const f = new FormData(e.currentTarget);
    const common = {
      function: f.get('function'),
      jobTitle: strOrUndef(f.get('jobTitle')),
      employmentType: employment,
      serviceCompanyId: strOrUndef(f.get('serviceCompanyId')) ?? null,
      accessWindows: windows,
      validFrom: f.get('validFrom'),
      validTo: strOrUndef(f.get('validTo')) ?? null,
    };
    const v = editing
      ? validate(staffUpdateSchema, { ...common, version: initial!.version })
      : validate(staffInputSchema, {
          ...common,
          scope,
          unitId: strOrUndef(f.get('unitId')) ?? null,
          ...(personMode === 'existing'
            ? { personId: personId || undefined }
            : { person: { fullName: f.get('fullName'), cpf: strOrUndef(f.get('cpf')), phone: strOrUndef(f.get('phone')), email: strOrUndef(f.get('email')) } }),
        });
    if (!v.ok) {
      setErrors(v.errors);
      setBanner('Confira os campos destacados');
      return;
    }
    setErrors({});
    setSaving(true);
    const r = editing ? await bff<{ version: number }>('PATCH', `staff/${initial!.id}`, v.data) : await bff<{ id: string }>('POST', 'staff', v.data);
    setSaving(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      setBanner(r.error.message);
      return;
    }
    if (editing) {
      onSaved?.();
      router.refresh();
    } else {
      router.push(`/colaboradores/${(r.data as { id: string }).id}?criado=1`);
    }
  }

  const err = (k: string) => errors[k] ?? errors[`person.${k}`];
  const activeCompanies = companies.filter((c) => c.active);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {banner && <Alert kind="error">{banner}</Alert>}

      {!editing && (
        <Section title="Dados pessoais">
          <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="Pessoa">
            {(
              [
                ['new', 'Nova pessoa'],
                ['existing', 'Pessoa já cadastrada'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="personMode" checked={personMode === k} onChange={() => setPersonMode(k)} className="h-5 w-5 accent-primary" />
                {label}
              </label>
            ))}
          </div>
          {personMode === 'new' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field name="fullName" label="Nome completo" autoComplete="off" error={err('fullName')} className="sm:col-span-2" />
              <Field name="cpf" label="CPF (opcional)" inputMode="numeric" error={err('cpf')} hint="Guardado cifrado; aparece mascarado." />
              <Field name="phone" label="Telefone (opcional)" inputMode="tel" error={err('phone')} />
              <Field name="email" label="E-mail (opcional)" type="email" error={err('email')} className="sm:col-span-2" />
            </div>
          ) : (
            <div className="space-y-2">
              <Field label="Buscar por nome, e-mail ou CPF" onChange={(e) => void search(e.target.value)} error={err('personId')} />
              {found.length > 0 && (
                <ul className="divide-y divide-ink-muted/20 rounded-lg border border-ink-muted/20" aria-label="Pessoas encontradas">
                  {found.map((p) => (
                    <li key={p.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                        <input type="radio" name="personId" checked={personId === p.id} onChange={() => setPersonId(p.id)} className="h-5 w-5 accent-primary" />
                        <span>
                          {p.fullName}
                          <span className="block text-ink-muted">{[p.cpfMasked, p.email].filter(Boolean).join(' · ') || 'Sem CPF ou e-mail'}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Section>
      )}

      <Section title="Vínculo">
        <div className="grid gap-4 sm:grid-cols-2">
          {!editing && (
            <SelectField name="scope" label="Escopo" value={scope} onChange={(e) => setScope(e.target.value as StaffScope)}>
              {STAFF_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {STAFF_SCOPE_LABELS[s]}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField name="function" label="Função" defaultValue={initial?.function ?? (scope === 'unit_staff' ? 'housekeeper' : 'doorman')} error={err('function')}>
            {STAFF_FUNCTIONS.map((fn) => (
              <option key={fn} value={fn}>
                {STAFF_FUNCTION_LABELS[fn]}
              </option>
            ))}
          </SelectField>
          <Field name="jobTitle" label="Cargo (opcional)" defaultValue={initial?.jobTitle ?? ''} error={err('jobTitle')} />
          <SelectField name="employmentType" label="Tipo de contratação" value={employment} onChange={(e) => setEmployment(e.target.value as EmploymentType)}>
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EMPLOYMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </SelectField>
          {employment === 'outsourced' && (
            <SelectField name="serviceCompanyId" label="Empresa terceirizada" defaultValue={initial?.serviceCompanyId ?? ''} error={err('serviceCompanyId')}>
              <option value="">{activeCompanies.length ? 'Escolha a empresa' : 'Cadastre uma empresa na aba Empresas'}</option>
              {activeCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName} · {c.serviceType}
                </option>
              ))}
            </SelectField>
          )}
          {!editing && scope === 'unit_staff' && (
            <SelectField name="unitId" label="Unidade" defaultValue="" error={err('unitId')}>
              <option value="">Escolha a unidade</option>
              {units
                .filter((u) => u.active)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {[u.structurePath, u.code].filter(Boolean).join(' › ')}
                  </option>
                ))}
            </SelectField>
          )}
          {editing && initial?.unitLabel && <p className="text-sm sm:col-span-2">Unidade: {initial.unitLabel}</p>}
        </div>
      </Section>

      <Section title="Janelas de acesso">
        <p className="text-sm text-ink-muted">Fora destas janelas a portaria e os equipamentos negam a entrada. Fim antes do início vale para turno da noite.</p>
        <WindowEditor value={windows} onChange={setWindows} error={err('accessWindows') ?? Object.entries(errors).find(([k]) => k.startsWith('accessWindows.'))?.[1]} />
      </Section>

      <Section title="Validade do acesso">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Início
            <input name="validFrom" type="date" defaultValue={initial?.validFrom ?? todayLocal()} className={`${inputClass} mt-1 border-ink-muted/30`} />
          </label>
          <div>
            <label className="text-sm font-medium" htmlFor="validTo">
              Fim {scope === 'service_provider' ? '(obrigatório para prestador eventual)' : '(opcional)'}
            </label>
            <input id="validTo" name="validTo" type="date" defaultValue={initial?.validTo ?? ''} aria-invalid={Boolean(err('validTo'))} className={`${inputClass} mt-1 ${err('validTo') ? 'border-danger' : 'border-ink-muted/30'}`} />
            {err('validTo') && <p className="mt-1 text-sm text-danger">{err('validTo')}</p>}
          </div>
        </div>
      </Section>

      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonPrimary} disabled={saving}>
          {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar colaborador'}
        </button>
        {editing && onSaved && (
          <button type="button" className={buttonSecondary} onClick={onSaved}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
