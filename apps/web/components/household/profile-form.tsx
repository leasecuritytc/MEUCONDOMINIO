'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CONCIERGE_KINDS, CONCIERGE_LABELS, effectiveLabels, newWord, pluralize, tenantProfileSchema, type ConciergeKind, type TenantProfileView } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { strOrUndef, validate, type FieldErrors } from '@/lib/form';

/** Perfil do contratante: nome fantasia, portaria e nomenclatura própria (E2.5). */
export function ProfileForm({ profile, canEdit }: { profile: TenantProfileView; canEdit: boolean }) {
  const router = useRouter();
  const [structure, setStructure] = useState(profile.labelStructure ?? '');
  const [unit, setUnit] = useState(profile.labelUnit ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = effectiveLabels({ segment: profile.segment, subtype: profile.subtype, labelStructure: structure, labelUnit: unit });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(tenantProfileSchema, {
      tradeName: strOrUndef(f.get('tradeName')),
      concierge: strOrUndef(f.get('concierge')) ?? null,
      labelStructure: strOrUndef(f.get('labelStructure')),
      labelUnit: strOrUndef(f.get('labelUnit')),
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff('PATCH', 'tenant/profile', v.data);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setError(null);
    setNotice('Perfil salvo. Os nomes já valem nas telas.');
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {notice && <Alert kind="success">{notice}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4" disabled={!canEdit}>
        <legend className="px-1 font-semibold">Dados gerais</legend>
        <p className="text-sm text-ink-muted">
          {profile.legalName} · tipo “{profile.segment === 'business' ? 'empresa' : profile.subtype}”. Tipo, CNPJ e unidades contratadas são definidos pela SECURITY3C.
        </p>
        <Field name="tradeName" label="Nome fantasia (opcional)" defaultValue={profile.tradeName ?? ''} error={errors.tradeName} />
        <SelectField name="concierge" label="Portaria" defaultValue={profile.concierge ?? ''} error={errors.concierge}>
          <option value="">Não informada</option>
          {CONCIERGE_KINDS.map((k: ConciergeKind) => (
            <option key={k} value={k}>
              {CONCIERGE_LABELS[k]}
            </option>
          ))}
        </SelectField>
      </fieldset>

      <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4" disabled={!canEdit}>
        <legend className="px-1 font-semibold">Nomenclatura</legend>
        <p className="text-sm text-ink-muted">
          Como o sistema chama os níveis e as unidades do seu {profile.segment === 'business' ? 'negócio' : 'condomínio'}. Deixe em branco para usar o padrão (
          {profile.defaultLabels.structure} / {profile.defaultLabels.unit}).
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="labelStructure" label="Nome do nível" placeholder={profile.defaultLabels.structure} value={structure} onChange={(e) => setStructure(e.target.value)} error={errors.labelStructure} />
          <Field name="labelUnit" label="Nome da unidade" placeholder={profile.defaultLabels.unit} value={unit} onChange={(e) => setUnit(e.target.value)} error={errors.labelUnit} />
        </div>
        <p className="text-sm" aria-live="polite">
          Nas telas aparecerá: <strong>{pluralize(preview.unit)}</strong>, “{newWord(preview.unit)} {preview.unit.toLowerCase()}” e “{preview.structure}”.
        </p>
      </fieldset>

      {canEdit && (
        <button type="submit" className={buttonPrimary} disabled={busy}>
          Salvar perfil
        </button>
      )}
    </form>
  );
}
