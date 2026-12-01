'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ASAAS_MODES, connectAsaasSchema, financeSettingsSchema, type ConnectionView, type FinanceSettings } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

const MODE_LABELS = { mock: 'Teste (simulado)', sandbox: 'Sandbox do Asaas', production: 'Produção' } as const;

/** Conta Asaas do condomínio. A chave é enviada uma vez e nunca volta: só os 4 últimos caracteres. */
export function ConnectionPanel({ connection, devMock }: { connection: ConnectionView; devMock: boolean }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const connected = connection.status === 'connected';

  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(connectAsaasSchema, { mode: f.get('mode'), apiKey: f.get('apiKey') });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<{ webhookToken?: string; webhookUrl: string | null }>('POST', 'finance/connection', v.data);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: r.data.webhookToken ? `Conectado em modo de teste. Token do webhook (aparece uma vez): ${r.data.webhookToken}` : 'Conta do Asaas conectada.' });
    router.refresh();
  }

  async function disconnect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
    setBusy(true);
    const r = await bff('POST', 'finance/connection/disconnect', { reason });
    setBusy(false);
    if (!r.ok) return setErrors(r.error.fields ?? { reason: r.error.message });
    router.refresh();
  }

  return (
    <section aria-labelledby="asaas" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 id="asaas" className="mb-1 text-lg font-semibold">
        Conta do Asaas
      </h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {connected ? (
        <div className="space-y-3">
          <p className="text-sm">
            <span aria-hidden="true">✓ </span>Conectada ({MODE_LABELS[connection.mode ?? 'mock']}). Chave terminada em <strong>{connection.keyLast4}</strong>. CNPJ {connection.accountCnpj}.
          </p>
          <p className="text-sm text-ink-muted">Este sistema só cria e cancela cobranças: não faz transferência, saque nem altera a conta bancária.</p>
          <form onSubmit={disconnect} noValidate className="flex flex-wrap items-end gap-2">
            <Field name="reason" label="Motivo para desconectar" error={errors.reason} className="min-w-[14rem] flex-1" />
            <button className={buttonSecondary} disabled={busy}>
              Desconectar
            </button>
          </form>
        </div>
      ) : (
        <form onSubmit={connect} noValidate className="space-y-3">
          <p className="text-sm text-ink-muted">
            {connection.status === 'disconnected' ? `Desconectada: ${connection.disconnectReason}. ` : ''}Cole a chave de API da conta Asaas deste condomínio. Ela é guardada cifrada e nunca é exibida de novo.
          </p>
          <SelectField name="mode" label="Ambiente" error={errors.mode} defaultValue={devMock ? 'mock' : 'sandbox'}>
            {ASAAS_MODES.filter((m) => devMock || m !== 'mock').map((m) => (
              <option key={m} value={m}>
                {MODE_LABELS[m]}
              </option>
            ))}
          </SelectField>
          <Field name="apiKey" type="password" autoComplete="off" label="Chave de API" error={errors.apiKey} hint={devMock ? 'Teste: mock_ seguido do CNPJ do condomínio.' : undefined} />
          <button className={buttonPrimary} disabled={busy}>
            {busy ? 'Validando…' : 'Conectar'}
          </button>
        </form>
      )}
    </section>
  );
}

const pct = (bp: number) => (bp / 100).toFixed(2).replace('.', ',');

/** Dia de vencimento, multa, juros e desconto (limites do Código Civil, art. 1.336). */
export function SettingsPanel({ settings }: { settings: FinanceSettings }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const bp = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? '0').replace(',', '.')) * 100);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(financeSettingsSchema, { dueDay: Number(f.get('dueDay')), fineBp: bp(f.get('fine')), interestBp: bp(f.get('interest')), discountBp: bp(f.get('discount')), discountDays: Number(f.get('discountDays') || 0) });
    if (!v.ok) return setErrors({ dueDay: v.errors.dueDay ?? '', fine: v.errors.fineBp ?? '', interest: v.errors.interestBp ?? '', discount: v.errors.discountBp ?? '', discountDays: v.errors.discountDays ?? '' });
    setErrors({});
    const r = await bff('POST', 'finance/settings', v.data);
    setMsg(r.ok ? { kind: 'success', text: 'Regras salvas. Valem para as próximas cobranças.' } : { kind: 'error', text: r.error.message });
    if (r.ok) router.refresh();
  }

  return (
    <section aria-labelledby="regras" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 id="regras" className="mb-3 text-lg font-semibold">
        Regras de cobrança
      </h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <form onSubmit={save} noValidate className="grid gap-3 sm:grid-cols-2">
        <Field name="dueDay" type="number" inputMode="numeric" min={1} max={28} defaultValue={settings.dueDay} label="Dia do vencimento (1 a 28)" error={errors.dueDay} />
        <Field name="fine" inputMode="decimal" defaultValue={pct(settings.fineBp)} label="Multa por atraso (%)" hint="Máximo de 2%" error={errors.fine} />
        <Field name="interest" inputMode="decimal" defaultValue={pct(settings.interestBp)} label="Juros ao mês (%)" hint="Máximo de 1%" error={errors.interest} />
        <Field name="discount" inputMode="decimal" defaultValue={pct(settings.discountBp)} label="Desconto por pagar antes (%)" error={errors.discount} />
        <Field name="discountDays" type="number" inputMode="numeric" min={0} max={30} defaultValue={settings.discountDays} label="Dias de antecedência do desconto" error={errors.discountDays} />
        <div className="flex items-end">
          <button className={buttonPrimary}>Salvar regras</button>
        </div>
      </form>
    </section>
  );
}
