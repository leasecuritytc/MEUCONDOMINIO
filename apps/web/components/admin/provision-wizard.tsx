'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { tenantOnboardingRequestSchema, type ProvisionTenantResponse } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

const SUBTYPES = {
  condominium: [
    ['vertical', 'Condomínio vertical (prédio)'],
    ['horizontal', 'Condomínio horizontal (casas)'],
    ['mixed', 'Misto'],
    ['commercial', 'Comercial'],
    ['allotment', 'Loteamento'],
  ],
  business: [
    ['restaurant', 'Restaurante'],
    ['workshop', 'Oficina'],
    ['clinic', 'Clínica'],
    ['retail', 'Comércio'],
    ['office', 'Escritório'],
    ['other', 'Outro'],
  ],
} as const;

const STEPS = ['Contratante', 'Endereço', 'Síndico'] as const;
type Values = Record<string, string>;

/** Monta o objeto do schema a partir dos campos planos do formulário. */
function toRequest(v: Values) {
  return {
    legalName: v.legalName ?? '',
    cnpj: v.cnpj ?? '',
    segment: v.segment ?? 'condominium',
    subtype: v.subtype ?? '',
    contractedUnits: Number(v.contractedUnits || 0),
    address: {
      cep: v.cep ?? '',
      street: v.street ?? '',
      number: v.number ?? '',
      neighborhood: v.neighborhood || undefined,
      complement: v.complement || undefined,
      city: v.city ?? '',
      uf: v.uf ?? '',
    },
    syndic: { displayName: v.syndicName ?? '', email: v.syndicEmail ?? '', mandateEnd: v.mandateEnd ?? '' },
  };
}

const STEP_FIELDS: string[][] = [
  ['legalName', 'cnpj', 'segment', 'subtype', 'contractedUnits'],
  ['address.cep', 'address.street', 'address.number', 'address.neighborhood', 'address.complement', 'address.city', 'address.uf'],
  ['syndic.displayName', 'syndic.email', 'syndic.mandateEnd'],
];
const FIELD_NAME: Record<string, string> = {
  'address.cep': 'cep',
  'address.street': 'street',
  'address.number': 'number',
  'address.neighborhood': 'neighborhood',
  'address.complement': 'complement',
  'address.city': 'city',
  'address.uf': 'uf',
  'syndic.displayName': 'syndicName',
  'syndic.email': 'syndicEmail',
  'syndic.mandateEnd': 'mandateEnd',
};

/** Wizard de provisionamento (E1.5): valida cada etapa com o mesmo schema usado pela API. */
export function ProvisionWizard() {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>({ segment: 'condominium', subtype: 'vertical' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ProvisionTenantResponse | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => headingRef.current?.focus(), [step, result]);

  function collect(form: HTMLFormElement): Values {
    const next = { ...values };
    new FormData(form).forEach((v, k) => (next[k] = String(v)));
    return next;
  }

  function validate(v: Values, upTo: number): Record<string, string> {
    const parsed = tenantOnboardingRequestSchema.safeParse(toRequest(v));
    if (parsed.success) return {};
    const wanted = new Set(STEP_FIELDS.slice(0, upTo + 1).flat());
    const errs: Record<string, string> = {};
    for (const i of parsed.error.issues) {
      const path = i.path.join('.');
      if (wanted.has(path)) errs[FIELD_NAME[path] ?? path] ??= i.message;
    }
    return errs;
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = collect(e.currentTarget);
    setValues(v);
    const errs = validate(v, step);
    setErrors(errs);
    if (Object.keys(errs).length) {
      formRef.current?.querySelector<HTMLElement>(`[name="${Object.keys(errs)[0]}"]`)?.focus();
      return;
    }
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    setLoading(true);
    setBanner(null);
    const r = await bff<ProvisionTenantResponse>('POST', 'platform/tenants', toRequest(v));
    setLoading(false);
    if (r.ok) setResult(r.data);
    else setBanner(r.error.message);
  }

  if (result) {
    return (
      <section aria-labelledby="ok" className="space-y-4 rounded-xl bg-surface p-6">
        <h2 id="ok" ref={headingRef} tabIndex={-1} className="text-lg font-semibold">
          Contratante cadastrado
        </h2>
        <p className="text-sm">
          {values.legalName} está em período de teste. Envie o link abaixo para {values.syndicName} ({values.syndicEmail}). Ele vale 72 horas e só pode ser usado uma vez.
        </p>
        <p className="break-all rounded bg-surface-muted p-2 font-mono text-xs">{result.syndicInvite.acceptUrl}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} onClick={() => navigator.clipboard.writeText(result.syndicInvite.acceptUrl).catch(() => undefined)}>
            Copiar link
          </button>
          <a href="/superadmin" className={buttonSecondary}>
            Ver contratantes
          </a>
        </div>
      </section>
    );
  }

  const segment = (values.segment ?? 'condominium') as keyof typeof SUBTYPES;
  return (
    <form ref={formRef} noValidate onSubmit={onSubmit} className="space-y-5 rounded-xl bg-surface p-4 sm:p-6">
      <ol className="flex gap-2 text-sm" aria-label="Etapas">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? 'step' : undefined}
            className={`flex-1 rounded-lg border px-2 py-2 text-center ${i === step ? 'border-primary font-semibold text-primary' : 'border-ink-muted/20 text-ink-muted'}`}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>
      <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold">
        {STEPS[step]}
      </h2>
      {banner && <Alert kind="error">{banner}</Alert>}

      {step === 0 && (
        <div className="space-y-4" key="s0">
          <Field label="Razão social" name="legalName" defaultValue={values.legalName} error={errors.legalName} />
          <Field label="CNPJ" name="cnpj" inputMode="numeric" defaultValue={values.cnpj} error={errors.cnpj} />
          <SelectField
            label="Segmento"
            name="segment"
            value={segment}
            onChange={(e) => setValues({ ...values, segment: e.target.value, subtype: SUBTYPES[e.target.value as keyof typeof SUBTYPES][0][0] })}
            error={errors.segment}
          >
            <option value="condominium">Condomínio</option>
            <option value="business">Empresa (PJ)</option>
          </SelectField>
          <SelectField label="Tipo" name="subtype" value={values.subtype} onChange={(e) => setValues({ ...values, subtype: e.target.value })} error={errors.subtype}>
            {SUBTYPES[segment].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SelectField>
          <Field label="Unidades contratadas" name="contractedUnits" type="number" min={1} inputMode="numeric" defaultValue={values.contractedUnits} error={errors.contractedUnits} />
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-4 sm:grid-cols-6" key="s1">
          <Field className="sm:col-span-2" label="CEP" name="cep" inputMode="numeric" defaultValue={values.cep} error={errors.cep} />
          <Field className="sm:col-span-4" label="Logradouro" name="street" defaultValue={values.street} error={errors.street} />
          <Field className="sm:col-span-2" label="Número" name="number" defaultValue={values.number} error={errors.number} />
          <Field className="sm:col-span-4" label="Complemento (opcional)" name="complement" defaultValue={values.complement} error={errors.complement} />
          <Field className="sm:col-span-3" label="Bairro (opcional)" name="neighborhood" defaultValue={values.neighborhood} error={errors.neighborhood} />
          <Field className="sm:col-span-2" label="Cidade" name="city" defaultValue={values.city} error={errors.city} />
          <Field className="sm:col-span-1" label="UF" name="uf" maxLength={2} defaultValue={values.uf} error={errors.uf} />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4" key="s2">
          <Field label="Nome do síndico(a)" name="syndicName" autoComplete="off" defaultValue={values.syndicName} error={errors.syndicName} />
          <Field label="E-mail do síndico(a)" name="syndicEmail" type="email" autoComplete="off" defaultValue={values.syndicEmail} error={errors.syndicEmail} />
          <Field label="Fim do mandato" name="mandateEnd" type="date" defaultValue={values.mandateEnd} error={errors.mandateEnd} />
        </div>
      )}

      <div className="flex justify-between gap-2">
        {step > 0 ? (
          <button type="button" className={buttonSecondary} onClick={() => formRef.current && (setValues(collect(formRef.current)), setStep(step - 1))}>
            Voltar
          </button>
        ) : (
          <span />
        )}
        <button type="submit" disabled={loading} aria-busy={loading} className={buttonPrimary}>
          {step < STEPS.length - 1 ? 'Continuar' : loading ? 'Cadastrando…' : 'Cadastrar e convidar síndico'}
        </button>
      </div>
    </form>
  );
}
