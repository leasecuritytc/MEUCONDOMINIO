'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { LGPD_KINDS, LGPD_KIND_LABELS, lgpdRequestInputSchema, lgpdResolveSchema } from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

export function LgpdRequestForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const v = validate(lgpdRequestInputSchema, { kind: f.get('kind'), description: f.get('description') });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff('POST', 'lgpd/requests', v.data);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: 'Pedido registrado. A administração responde em até 15 dias.' });
    form.reset();
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">Novo pedido</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <SelectField name="kind" label="O que você precisa?" error={errors.kind}>
        {LGPD_KINDS.map((k) => (
          <option key={k} value={k}>
            {LGPD_KIND_LABELS[k]}
          </option>
        ))}
      </SelectField>
      <Field name="description" label="Conte o que você precisa" error={errors.description} />
      <button className={buttonPrimary}>Enviar pedido</button>
    </form>
  );
}

export function LgpdResolveForm({ id, kind, status }: { id: string; kind: string; status: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function start() {
    const r = await bff('POST', `lgpd/requests/${id}/start`, {});
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(lgpdResolveSchema, { outcome: f.get('outcome'), resolution: f.get('resolution'), anonymize: f.get('anonymize') === 'on' });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff('POST', `lgpd/requests/${id}/resolve`, v.data);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <div className="mt-2 space-y-2">
      {err && <Alert kind="error">{err}</Alert>}
      {status === 'open' && (
        <button type="button" className={buttonSecondary} onClick={start}>
          Iniciar análise
        </button>
      )}
      {!open ? (
        <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
          Responder
        </button>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-2">
          <SelectField name="outcome" label="Resultado" error={errors.outcome}>
            <option value="fulfilled">Atender</option>
            <option value="rejected">Recusar</option>
          </SelectField>
          <Field name="resolution" label="Resposta ao titular" error={errors.resolution} />
          {kind === 'anonymization' && <Checkbox name="anonymize" label="Anonimizar os dados da pessoa agora (irreversível; o histórico financeiro é mantido)" error={errors.anonymize} />}
          <div className="flex gap-2">
            <button className={buttonPrimary}>Enviar resposta</button>
            <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
              Voltar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

interface VerifyResult { allOk: boolean; checkedAt: string; chains: { chain: string; count: number; ok: boolean; brokenAt: number | null; reason: string | null }[] }

export function VerifyButton() {
  const [res, setRes] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setErr(null);
    const r = await bff<VerifyResult>('POST', 'platform/audit/verify', {});
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setRes(r.data);
  }
  return (
    <div className="space-y-2">
      <button type="button" className={buttonPrimary} onClick={go} disabled={busy}>
        {busy ? 'Verificando…' : 'Verificar a integridade da cadeia'}
      </button>
      {err && <Alert kind="error">{err}</Alert>}
      {res && (
        <div role="status" className="text-sm">
          <p className={res.allOk ? 'font-medium text-success' : 'font-medium text-danger'}>
            <span aria-hidden="true">{res.allOk ? '✓ ' : '⚠ '}</span>
            {res.allOk ? `Íntegra: ${res.chains.length} cadeias verificadas.` : 'Há cadeia com registro adulterado ou faltando.'}
          </p>
          {!res.allOk && (
            <ul className="mt-1 list-disc pl-5">
              {res.chains.filter((c) => !c.ok).map((c) => (
                <li key={c.chain}>{c.chain}: problema no registro {c.brokenAt} ({c.reason === 'hash' ? 'conteúdo alterado' : c.reason === 'prev' ? 'elo anterior trocado' : 'registro removido'})</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
