'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { REPORT_KINDS, REPORT_KIND_LABELS, reportCancelSchema, reportCloseSchema, reportGenerateSchema, reportRequestInputSchema, type ReportKind } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const yearStart = () => `${today().slice(0, 4)}-01-01`;

/** Condomínio: solicita relatório ou documentação. Quem gera é só o superadmin (ADR-0022). */
export function ReportRequestForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [kind, setKind] = useState<ReportKind>('consultoria');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const v = validate(reportRequestInputSchema, { kind: f.get('kind'), purpose: f.get('purpose'), periodFrom: f.get('periodFrom'), periodTo: f.get('periodTo') });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff('POST', 'reports/requests', v.data);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: 'Solicitação enviada à SECURITY3C. Você acompanha a situação aqui.' });
    form.reset();
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">Nova solicitação</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <SelectField name="kind" label="Tipo de relatório" error={errors.kind} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
        {REPORT_KINDS.map((k) => (
          <option key={k} value={k}>
            {REPORT_KIND_LABELS[k].title}
          </option>
        ))}
      </SelectField>
      <p className="text-sm text-ink-muted">{REPORT_KIND_LABELS[kind].description}</p>
      <Field name="purpose" label="Para que você precisa do documento?" hint="Ex.: consultoria anual, assembleia, banco, seguradora." error={errors.purpose} maxLength={1000} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="periodFrom" type="date" label="Período: de" defaultValue={yearStart()} error={errors.periodFrom} />
        <Field name="periodTo" type="date" label="até" defaultValue={today()} error={errors.periodTo} />
      </div>
      <button className={buttonPrimary}>Enviar solicitação</button>
    </form>
  );
}

export function ReportCancelButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(reportCancelSchema, { reason: new FormData(e.currentTarget).get('reason') });
    if (!v.ok) return setErrors(v.errors);
    const r = await bff('POST', `reports/requests/${id}/cancel`, v.data);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  if (!open) {
    return (
      <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
        Cancelar solicitação
      </button>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="mt-2 space-y-2">
      {err && <Alert kind="error">{err}</Alert>}
      <Field name="reason" label="Motivo do cancelamento" error={errors.reason} />
      <div className="flex gap-2">
        <button className={buttonSecondary}>Confirmar cancelamento</button>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
          Voltar
        </button>
      </div>
    </form>
  );
}

/** Superadmin: gera o documento (de uma solicitação ou por iniciativa própria). */
export function ReportGenerateForm({ tenants, preset }: { tenants: { id: string; name: string }[]; preset?: { requestId: string; tenantId: string; kind: ReportKind; periodFrom: string; periodTo: string } }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(reportGenerateSchema, {
      tenantId: f.get('tenantId'),
      requestId: preset?.requestId,
      kind: f.get('kind'),
      periodFrom: f.get('periodFrom'),
      periodTo: f.get('periodTo'),
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<{ id: string }>('POST', 'platform/reports/documents', v.data);
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    router.push(`/superadmin/relatorios/${r.data.id}`);
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      {err && <Alert kind="error">{err}</Alert>}
      <SelectField name="tenantId" label="Condomínio" error={errors.tenantId} defaultValue={preset?.tenantId ?? ''} disabled={Boolean(preset)}>
        <option value="">Escolha…</option>
        {tenants.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </SelectField>
      {preset && <input type="hidden" name="tenantId" value={preset.tenantId} />}
      <SelectField name="kind" label="Tipo de relatório" error={errors.kind} defaultValue={preset?.kind ?? 'consultoria'}>
        {REPORT_KINDS.map((k) => (
          <option key={k} value={k}>
            {REPORT_KIND_LABELS[k].title}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="periodFrom" type="date" label="Período: de" defaultValue={preset?.periodFrom ?? yearStart()} error={errors.periodFrom} />
        <Field name="periodTo" type="date" label="até" defaultValue={preset?.periodTo ?? today()} error={errors.periodTo} />
      </div>
      <button className={buttonPrimary} disabled={busy} aria-busy={busy}>
        {busy ? 'Gerando…' : 'Gerar documento'}
      </button>
    </form>
  );
}

/** Superadmin: inicia, entrega ou recusa uma solicitação. */
export function ReportRequestActions({ id, status, documents }: { id: string; status: string; documents: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function start() {
    const r = await bff('POST', `platform/reports/requests/${id}/start`, {});
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(reportCloseSchema, { outcome: f.get('outcome'), note: f.get('note') });
    if (!v.ok) return setErrors(v.errors);
    const r = await bff('POST', `platform/reports/requests/${id}/close`, v.data);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <div className="mt-2 space-y-2">
      {err && <Alert kind="error">{err}</Alert>}
      <div className="flex flex-wrap gap-2">
        {status === 'requested' && (
          <button type="button" className={buttonSecondary} onClick={start}>
            Iniciar preparação
          </button>
        )}
        {!open && (
          <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
            Encerrar
          </button>
        )}
      </div>
      {open && (
        <form onSubmit={submit} noValidate className="space-y-2">
          <SelectField name="outcome" label="Resultado" error={errors.outcome} defaultValue={documents > 0 ? 'delivered' : 'rejected'}>
            <option value="delivered" disabled={documents === 0}>
              Entregue{documents === 0 ? ' (gere o documento antes)' : ''}
            </option>
            <option value="rejected">Recusado</option>
          </SelectField>
          <Field name="note" label="Como foi entregue ou por que foi recusado" error={errors.note} />
          <div className="flex gap-2">
            <button className={buttonSecondary}>Confirmar</button>
            <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
              Voltar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function PrintButton() {
  return (
    <button type="button" className={`${buttonSecondary} print:hidden`} onClick={() => window.print()}>
      Imprimir ou salvar em PDF
    </button>
  );
}
