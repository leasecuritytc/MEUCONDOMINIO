'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  CATALOG_KINDS,
  CATALOG_KIND_LABELS,
  METERS,
  METER_LABELS,
  catalogItemInputSchema,
  contractInputSchema,
  graceInputSchema,
  platformAsaasConfigSchema,
  type CatalogKind,
} from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { intOrUndef, validate, type FieldErrors } from '@/lib/form';
import { parseReais } from '@/lib/money';

/** Pede o motivo (mín. 10 caracteres) antes de uma ação que encerra algo. Nada é apagado. */
export function ReasonButton({ path, label, confirm = 'Confirmar' }: { path: string; label: string; confirm?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await bff('POST', path, { reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
    if (!r.ok) return setError(r.error.fields?.reason ?? r.error.message);
    setOpen(false);
    router.refresh();
  }
  if (!open)
    return (
      <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <form onSubmit={submit} noValidate className="mt-2 flex flex-wrap items-end gap-2">
      <Field name="reason" label="Motivo (mín. 10 caracteres)" error={error} className="min-w-[14rem] flex-1" autoFocus />
      <button className={buttonPrimary}>{confirm}</button>
      <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
        Voltar
      </button>
    </form>
  );
}

export function ActionButton({ path, label, body, kind = 'secondary' }: { path: string; label: string; body?: unknown; kind?: 'primary' | 'secondary' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setErr(null);
    const r = await bff('POST', path, body ?? {});
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <span>
      <button type="button" className={kind === 'primary' ? buttonPrimary : buttonSecondary} disabled={busy} onClick={go}>
        {busy ? 'Aguarde…' : label}
      </button>
      {err && (
        <span role="alert" className="ml-2 text-sm text-danger">
          {err}
        </span>
      )}
    </span>
  );
}

export function RunCycleForm({ defaultCycle }: { defaultCycle: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const r = await bff<{ created: number; skipped: number; issued: number; failed: number }>('POST', 'platform/billing/run', { cycle: String(new FormData(e.currentTarget).get('cycle')) });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.fields?.cycle ?? r.error.message });
    setMsg({ kind: r.data.failed ? 'error' : 'success', text: `Geradas ${r.data.created}, emitidas ${r.data.issued}, com falha ${r.data.failed}, já existentes ou sem contrato ${r.data.skipped}.` });
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-2">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="flex flex-wrap items-end gap-2">
        <Field name="cycle" label="Ciclo (AAAA-MM)" defaultValue={defaultCycle} className="w-40" inputMode="numeric" />
        <button className={buttonPrimary} disabled={busy}>
          {busy ? 'Gerando…' : 'Gerar e emitir faturas do ciclo'}
        </button>
      </div>
    </form>
  );
}

export function CatalogForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [kind, setKind] = useState<CatalogKind>('plan');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(catalogItemInputSchema, {
      code: f.get('code'),
      kind,
      name: f.get('name'),
      unitPriceCents: parseReais(String(f.get('price') ?? '')),
      floorCents: kind === 'plan' ? parseReais(String(f.get('floor') || '0')) : 0,
      includedQty: kind === 'addon_metered' ? (intOrUndef(f.get('included')) ?? 0) : 0,
      overageCents: kind === 'addon_metered' ? parseReais(String(f.get('overage') || '0')) : 0,
      meter: kind === 'addon_metered' ? f.get('meter') : undefined,
      entitlements: String(f.get('entitlements') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff('POST', 'platform/billing/catalog', v.data);
    if (!r.ok) return setErrors(r.error.fields ?? { code: r.error.message });
    setMsg('Item criado.');
    (e.target as HTMLFormElement).reset();
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4 sm:grid-cols-2">
      <h2 className="text-lg font-semibold sm:col-span-2">Novo item do catálogo</h2>
      {msg && (
        <div className="sm:col-span-2">
          <Alert kind="success">{msg}</Alert>
        </div>
      )}
      <SelectField name="kind" label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as CatalogKind)}>
        {CATALOG_KINDS.map((k) => (
          <option key={k} value={k}>
            {CATALOG_KIND_LABELS[k]}
          </option>
        ))}
      </SelectField>
      <Field name="code" label="Código (a-z, 0-9, _)" error={errors.code} />
      <Field name="name" label="Nome" error={errors.name} className="sm:col-span-2" />
      <Field name="price" label={kind === 'plan' ? 'Preço por unidade (R$)' : 'Preço (R$)'} error={errors.unitPriceCents} inputMode="decimal" />
      {kind === 'plan' && <Field name="floor" label="Valor mínimo mensal (R$)" error={errors.floorCents} inputMode="decimal" />}
      {kind === 'addon_metered' && (
        <>
          <SelectField name="meter" label="Medidor" error={errors.meter}>
            {METERS.map((m) => (
              <option key={m} value={m}>
                {METER_LABELS[m]}
              </option>
            ))}
          </SelectField>
          <Field name="included" label="Franquia incluída" error={errors.includedQty} inputMode="numeric" />
          <Field name="overage" label="Excedente por unidade (R$)" error={errors.overageCents} inputMode="decimal" />
        </>
      )}
      <Field name="entitlements" label="Módulos e canais liberados (separe por vírgula)" error={errors.entitlements} hint="Ex.: finance, maintenance, channel.whatsapp" className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <button className={buttonPrimary}>Criar item</button>
      </div>
    </form>
  );
}

export function AsaasConfigForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(platformAsaasConfigSchema, { environment: f.get('environment'), apiKey: f.get('apiKey'), accountCnpj: f.get('accountCnpj'), nfse: { serviceCode: String(f.get('serviceCode') ?? '') || undefined, emitOn: f.get('emitOn') } });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff<{ webhookToken?: string; webhookUrl: string | null }>('POST', 'platform/billing/asaas', v.data);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: r.data.webhookToken ? `Conta conectada. Token do webhook (aparece uma vez): ${r.data.webhookToken}` : 'Conta conectada.' });
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">{configured ? 'Trocar a chave' : 'Conectar a conta Asaas da SECURITY3C'}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <SelectField name="environment" label="Ambiente" error={errors.environment}>
        <option value="sandbox">Sandbox do Asaas</option>
        <option value="production">Produção</option>
        <option value="mock">Teste (simulado, não funciona em produção)</option>
      </SelectField>
      <Field name="accountCnpj" label="CNPJ da SECURITY3C" error={errors.accountCnpj} inputMode="numeric" />
      <Field name="apiKey" type="password" autoComplete="off" label="Chave de API" error={errors.apiKey} hint="Guardada cifrada e nunca exibida de novo. Teste: mock_ seguido do CNPJ." />
      <Field name="serviceCode" label="Código do serviço da NFS-e (opcional)" error={errors['nfse.serviceCode']} />
      <SelectField name="emitOn" label="Emitir a NFS-e" error={errors['nfse.emitOn']}>
        <option value="payment">Quando o pagamento for confirmado</option>
        <option value="issue">Quando a fatura for emitida</option>
      </SelectField>
      <button className={buttonPrimary}>Salvar e validar</button>
    </form>
  );
}

export interface CatalogOption { code: string; kind: CatalogKind; name: string; priceLabel: string }

export function ContractForm({ tenantId, catalog, isFirst, defaults }: { tenantId: string; catalog: CatalogOption[]; isFirst: boolean; defaults: { units: number; discountBp: number; billingDay: number; codes: string[] } }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const codes = f.getAll('item').map(String);
    const items = codes.map((code) => ({ code, qty: intOrUndef(f.get(`qty_${code}`)) ?? 1, installments: intOrUndef(f.get(`inst_${code}`)) }));
    const v = validate(contractInputSchema, {
      startsOn: f.get('startsOn'),
      unitsContracted: intOrUndef(f.get('units')),
      discountBp: Math.round(Number(String(f.get('discount') ?? '0').replace(',', '.')) * 100),
      loyaltyMonths: intOrUndef(f.get('loyalty')) ?? 0,
      billingDay: intOrUndef(f.get('billingDay')),
      trialDays: isFirst ? (intOrUndef(f.get('trialDays')) ?? 0) : 0,
      pastDueDays: intOrUndef(f.get('pastDue')),
      restrictedDays: intOrUndef(f.get('restricted')),
      suspendedDays: intOrUndef(f.get('suspended')),
      items,
      note: String(f.get('note') ?? '').trim() || undefined,
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff<{ version: number; complementInvoiceId: string | null }>('POST', `platform/billing/tenants/${tenantId}/contracts`, v.data);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Contrato versão ${r.data.version} criado.${r.data.complementInvoiceId ? ' Gerada fatura complementar do ajuste.' : ''}` });
    router.refresh();
  }
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4 sm:grid-cols-2">
      <h2 className="text-lg font-semibold sm:col-span-2">{isFirst ? 'Primeiro contrato' : 'Nova versão do contrato'}</h2>
      {msg && (
        <div className="sm:col-span-2">
          <Alert kind={msg.kind}>{msg.text}</Alert>
        </div>
      )}
      <Field name="startsOn" type="date" label="Início" defaultValue={today} error={errors.startsOn} />
      <Field name="units" label="Unidades contratadas" defaultValue={String(defaults.units)} error={errors.unitsContracted} inputMode="numeric" />
      <Field name="discount" label="Desconto comercial (%)" defaultValue={String(defaults.discountBp / 100)} error={errors.discountBp} inputMode="decimal" />
      <Field name="loyalty" label="Fidelidade (meses)" defaultValue="0" error={errors.loyaltyMonths} inputMode="numeric" />
      <Field name="billingDay" label="Dia do vencimento (1 a 28)" defaultValue={String(defaults.billingDay)} error={errors.billingDay} inputMode="numeric" />
      {isFirst && <Field name="trialDays" label="Dias de teste (0 a 30)" defaultValue="0" error={errors.trialDays} inputMode="numeric" />}
      <Field name="pastDue" label="Atraso a partir de (dias)" defaultValue="15" error={errors.pastDueDays} inputMode="numeric" />
      <Field name="restricted" label="Restrição a partir de (dias)" defaultValue="30" error={errors.restrictedDays} inputMode="numeric" />
      <Field name="suspended" label="Suspensão a partir de (dias)" defaultValue="60" error={errors.suspendedDays} inputMode="numeric" />
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">Itens do contrato (um plano)</legend>
        {errors.items && (
          <p role="alert" className="mb-1 text-sm text-danger">
            {errors.items}
          </p>
        )}
        <ul className="space-y-2">
          {catalog.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center gap-3 rounded-lg border border-ink-muted/15 p-2">
              <Checkbox name="item" value={c.code} defaultChecked={defaults.codes.includes(c.code)} label={`${c.name} (${CATALOG_KIND_LABELS[c.kind]}, ${c.priceLabel})`} />
              <Field name={`qty_${c.code}`} label="Qtd." defaultValue="1" className="w-20" inputMode="numeric" />
              {c.kind === 'service_one_time' && <Field name={`inst_${c.code}`} label="Parcelas" defaultValue="1" className="w-24" inputMode="numeric" />}
            </li>
          ))}
        </ul>
      </fieldset>
      <Field name="note" label="Observação (opcional)" className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <button className={buttonPrimary}>Salvar nova versão</button>
        <p className="mt-1 text-sm text-ink-muted">A versão anterior fica guardada. O síndico precisa aceitar a nova versão.</p>
      </div>
    </form>
  );
}

export function GraceForm({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(graceInputSchema, { until: f.get('until'), reason: f.get('reason') });
    if (!v.ok) return setErrors(v.errors);
    const r = await bff('POST', `platform/billing/tenants/${tenantId}/grace`, v.data);
    if (!r.ok) return setErrors(r.error.fields ?? { until: r.error.message });
    setErrors({});
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
      <Field name="until" type="date" label="Carência até" error={errors.until} />
      <Field name="reason" label="Motivo" error={errors.reason} className="min-w-[14rem] flex-1" />
      <button className={buttonSecondary}>Conceder carência</button>
    </form>
  );
}

export function AcceptButton() {
  return <ActionButton path="subscription/accept" label="Aceitar o contrato" kind="primary" />;
}
