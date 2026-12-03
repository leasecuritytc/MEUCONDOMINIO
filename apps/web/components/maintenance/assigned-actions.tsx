'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { AssigneeOption, AssignedWorkOrder } from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

/** Ações do executante (prestador ou zelador) sobre a OS atribuída a ele. Sem valores nem aprovação. */
export function AssignedActions({ wo }: { wo: AssignedWorkOrder }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [checks, setChecks] = useState(wo.checklist);
  async function call(path: string, body: unknown = {}) {
    setErr(null);
    const r = await bff('POST', `maintenance/assigned/${wo.id}/${path}`, body);
    if (!r.ok) {
      setErr(r.error.fields ? Object.values(r.error.fields).join('. ') : r.error.message);
      return false;
    }
    router.refresh();
    return true;
  }
  async function toggle(i: number, done: boolean) {
    const next = checks.map((c, n) => (n === i ? { ...c, done } : c));
    setChecks(next);
    if (!(await call('checklist', { items: next }))) setChecks(checks);
  }
  async function note(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await call('notes', { note: String(new FormData(form).get('note') ?? '') })) form.reset();
  }
  async function hold(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await call('hold', { reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
  }
  async function complete(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = Number(new FormData(e.currentTarget).get('warrantyDays') || 0);
    await call('complete', { warrantyDays: Number.isInteger(d) ? d : 0 });
  }
  return (
    <div className="space-y-4">
      {err && <Alert kind="error">{err}</Alert>}
      {wo.status === 'approved' && <Alert kind="info">OS aprovada e atribuída a você. A administração ainda vai marcar a data da visita; por enquanto dá para registrar observações.</Alert>}
      {wo.status === 'scheduled' && (
        <button type="button" className={buttonPrimary} onClick={() => call('start')}>
          Iniciar o serviço
        </button>
      )}
      {(wo.status === 'on_hold' || wo.status === 'rejected') && (
        <button type="button" className={buttonPrimary} onClick={() => call('resume')}>
          Retomar o serviço
        </button>
      )}
      {wo.status === 'in_progress' && (
        <>
          {checks.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Checklist</legend>
              {checks.map((c, i) => (
                <Checkbox key={c.text} label={c.text} checked={c.done} onChange={(e) => toggle(i, e.target.checked)} />
              ))}
            </fieldset>
          )}
          <form onSubmit={complete} noValidate className="flex flex-wrap items-end gap-2">
            <Field name="warrantyDays" label="Garantia do serviço (dias)" defaultValue="0" inputMode="numeric" className="w-48" />
            <button className={buttonPrimary}>Concluir o serviço</button>
          </form>
          <form onSubmit={hold} noValidate className="flex flex-wrap items-end gap-2">
            <Field name="reason" label="Motivo para pausar" className="min-w-[14rem] flex-1" />
            <button className={buttonSecondary}>Pausar</button>
          </form>
        </>
      )}
      {wo.status !== 'completed' && (
        <form onSubmit={note} noValidate className="flex flex-wrap items-end gap-2">
          <Field name="note" label="Registrar uma observação" className="min-w-[14rem] flex-1" />
          <button className={buttonSecondary}>Registrar</button>
        </form>
      )}
    </div>
  );
}

/** Gestão: quem executa a OS. */
export function AssignPanel({ woId, current, options }: { woId: string; current: AssigneeOption | null; options: AssigneeOption[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = String(new FormData(e.currentTarget).get('userId') ?? '');
    const r = await bff('POST', `maintenance/work-orders/${woId}/assign`, { userId: v || null });
    if (!r.ok) return setErr(r.error.message);
    setErr(null);
    router.refresh();
  }
  return (
    <section aria-labelledby="resp" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 id="resp" className="mb-1 text-lg font-semibold">Responsável pela execução</h2>
      <p className="mb-2 text-sm text-ink-muted">O responsável vê só esta OS, sem valores, cotações ou aprovação, e registra o andamento.</p>
      {err && <Alert kind="error">{err}</Alert>}
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
        <SelectField name="userId" label="Responsável" defaultValue={current?.userId ?? ''} className="min-w-[14rem] flex-1">
          <option value="">Ninguém</option>
          {options.map((o) => (
            <option key={o.userId} value={o.userId}>
              {o.name}
            </option>
          ))}
        </SelectField>
        <button className={buttonSecondary}>Salvar</button>
      </form>
    </section>
  );
}
