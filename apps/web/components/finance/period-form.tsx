'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PERIOD_KINDS, SPLIT_METHODS, SPLIT_METHOD_LABELS, CHARGE_KIND_LABELS, periodInputSchema } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

/** Nova competência. O valor é digitado em reais e vira centavos inteiros sem float. */
export function PeriodForm({ defaultCompetence, defaultDue }: { defaultCompetence: string; defaultDue: string }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const raw = String(f.get('total') ?? '').replace(/\./g, '').replace(',', '.');
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
    const totalCents = m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : NaN;
    const v = validate(periodInputSchema, { competence: f.get('competence'), description: f.get('description'), kind: f.get('kind'), method: f.get('method'), totalCents, dueDate: f.get('dueDate') });
    if (!v.ok) return setErrors({ ...v.errors, total: v.errors.totalCents ?? '' });
    setErrors({});
    const r = await bff<{ id: string }>('POST', 'finance/periods', v.data);
    if (!r.ok) return setBanner(r.error.message);
    router.push(`/financeiro/competencias/${r.data.id}`);
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4 sm:grid-cols-2">
      {banner && (
        <div className="sm:col-span-2">
          <Alert kind="error">{banner}</Alert>
        </div>
      )}
      <Field name="competence" label="Competência (AAAA-MM)" defaultValue={defaultCompetence} error={errors.competence} />
      <Field name="description" label="Descrição" defaultValue="Taxa condominial" error={errors.description} />
      <SelectField name="kind" label="Tipo" error={errors.kind}>
        {PERIOD_KINDS.map((k) => (
          <option key={k} value={k}>
            {CHARGE_KIND_LABELS[k]}
          </option>
        ))}
      </SelectField>
      <SelectField name="method" label="Rateio" error={errors.method}>
        {SPLIT_METHODS.map((k) => (
          <option key={k} value={k}>
            {SPLIT_METHOD_LABELS[k]}
          </option>
        ))}
      </SelectField>
      <Field name="total" inputMode="decimal" label="Total a ratear (R$)" placeholder="10.000,00" error={errors.total} />
      <Field name="dueDate" type="date" label="Vencimento" defaultValue={defaultDue} error={errors.dueDate} />
      <div className="sm:col-span-2">
        <button className={buttonPrimary}>Criar e conferir rateio</button>
      </div>
    </form>
  );
}
