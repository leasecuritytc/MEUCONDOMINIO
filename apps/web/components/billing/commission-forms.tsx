'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PIX_KEY_LABELS, PIX_KEY_TYPES, resellerInputSchema, resellerLinkSchema } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

/** "10" ou "10,5" (%) → pontos-base inteiros, sem float acumulado. */
const pctToBp = (v: FormDataEntryValue | null): number | undefined => {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
};

export function ResellerForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(resellerInputSchema, { name: f.get('name'), document: f.get('document'), defaultCommissionBp: pctToBp(f.get('pct')), pixKeyType: f.get('pixKeyType'), pixKey: f.get('pixKey') });
    if (!v.ok) return setErrors({ ...v.errors, ...(v.errors.defaultCommissionBp ? { pct: v.errors.defaultCommissionBp } : {}) });
    setErrors({});
    const r = await bff('POST', 'platform/commissions/resellers', v.data);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">Novo revendedor</h2>
      <p className="text-sm text-ink-muted">Cadastrar revendedor e a chave Pix pede confirmação de identidade com senha e código.</p>
      {err && <Alert kind="error">{err}</Alert>}
      <Field name="name" label="Nome ou razão social" error={errors.name} />
      <Field name="document" label="CPF ou CNPJ" inputMode="numeric" error={errors.document} />
      <Field name="pct" label="Comissão padrão (% do valor pago)" inputMode="decimal" placeholder="10" error={errors.pct} />
      <SelectField name="pixKeyType" label="Tipo da chave Pix" error={errors.pixKeyType}>
        {PIX_KEY_TYPES.map((t) => <option key={t} value={t}>{PIX_KEY_LABELS[t]}</option>)}
      </SelectField>
      <Field name="pixKey" label="Chave Pix" autoComplete="off" error={errors.pixKey} />
      <button className={buttonPrimary}>Cadastrar</button>
    </form>
  );
}

export function LinkForm({ resellerId, tenants }: { resellerId: string; tenants: { id: string; name: string }[] }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const raw = String(f.get('pct') ?? '').trim();
    const v = validate(resellerLinkSchema, { tenantId: f.get('tenantId'), commissionBp: raw ? pctToBp(raw) : undefined });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff('POST', `platform/commissions/resellers/${resellerId}/tenants`, v.data);
    if (!r.ok) return setErr(r.error.message);
    setErr(null);
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="mt-2 flex flex-wrap items-end gap-2">
      <SelectField name="tenantId" label="Vincular condomínio" error={errors.tenantId} className="min-w-[14rem] flex-1">
        <option value="">Escolha…</option>
        {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </SelectField>
      <Field name="pct" label="Comissão (%, vazio = padrão)" inputMode="decimal" className="w-44" error={errors.commissionBp} />
      <button className={buttonPrimary}>Vincular</button>
      {err && <span role="alert" className="text-sm text-danger">{err}</span>}
    </form>
  );
}
