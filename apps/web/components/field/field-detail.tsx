'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { TICKET_PRIORITY_LABELS, WO_STATUS_LABELS, describeWorkOrderEvent, formatDateTimeBR, formatDuration, type AssignedWorkOrder, type FieldAction } from '@s3c/contracts';
import { Alert, Checkbox } from '@/components/ui/field';
import { send } from '@/lib/field/store';
import { useAssigned } from './use-field';

const big = 'inline-flex min-h-[56px] w-full items-center justify-center rounded-xl px-5 text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-60';
const primary = `${big} bg-primary text-white`;
const secondary = `${big} border border-ink-muted/40 bg-surface text-ink`;
const input = 'block min-h-[56px] w-full rounded-xl border border-ink-muted/30 bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

export function FieldDetail() {
  const id = useSearchParams().get('id') ?? '';
  const valid = /^[0-9a-f-]{36}$/i.test(id);
  const { data: w, queue, stale, error } = useAssigned<AssignedWorkOrder>(`maintenance/assigned/${valid ? id : 'x'}`, `wo:${id}`);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!valid) return <p role="alert" className="text-sm text-danger">OS inválida.</p>;
  if (error) return <div className="space-y-3"><p role="alert" className="rounded-lg border border-danger/40 p-3 text-sm text-danger">{error}</p><Link href="/campo" className={secondary}>Voltar</Link></div>;
  if (!w) return <p className="text-sm text-ink-muted" role="status">Carregando…</p>;
  const pendingN = queue.filter((q) => q.woId === w.id).length;

  async function act(action: FieldAction, body: Record<string, unknown> = {}): Promise<boolean> {
    setErr(null);
    setBusy(true);
    try {
      const r = await send(w!, action, body);
      if (!r.sent && !r.queued) { setErr(r.message); return false; }
      return true;
    } finally {
      setBusy(false);
    }
  }
  const toggle = (i: number, done: boolean) => act('checklist', { items: w.checklist.map((c, n) => (n === i ? { ...c, done } : c)) });
  const note = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget; if (await act('notes', { note: String(new FormData(f).get('note') ?? '') })) f.reset(); };
  const hold = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget; if (await act('hold', { reason: String(new FormData(f).get('reason') ?? '') })) f.reset(); };
  const complete = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = Number(new FormData(e.currentTarget).get('warrantyDays') || 0); await act('complete', { warrantyDays: Number.isInteger(d) && d >= 0 ? d : 0 }); };
  const active = ['scheduled', 'in_progress', 'on_hold', 'rejected'].includes(w.status);

  return (
    <div className="space-y-4">
      <Link href="/campo" className="inline-flex min-h-[44px] items-center text-sm text-primary underline">← Voltar para hoje</Link>
      <div>
        <h2 className="text-xl font-semibold">OS {w.protocol} · {w.title}</h2>
        <p className="text-sm text-ink-muted">{WO_STATUS_LABELS[w.status]}{w.assetName ? ` · ${w.assetName}` : ''} · prioridade {TICKET_PRIORITY_LABELS[w.priority]}{w.scheduledFor ? ` · visita ${formatDateTimeBR(w.scheduledFor)}` : ''}</p>
      </div>
      {stale && <p role="status" className="rounded-lg bg-warning/15 px-3 py-2 text-sm"><span aria-hidden="true">⚠ </span>Sem conexão: dados guardados às {new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' }).format(stale)}.</p>}
      {pendingN > 0 && <p role="status" className="rounded-lg bg-warning/15 px-3 py-2 text-sm"><span aria-hidden="true">⟳ </span>{pendingN} {pendingN === 1 ? 'ação desta OS aguarda' : 'ações desta OS aguardam'} envio.</p>}
      {err && <Alert kind="error">{err}</Alert>}
      {w.description && <p className="whitespace-pre-line text-sm">{w.description}</p>}

      {w.status === 'approved' && <Alert kind="info">OS aprovada e atribuída a você. A administração ainda vai marcar a data da visita; por enquanto dá para registrar observações.</Alert>}

      {active && (
        <section aria-label="Visita" className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <h3 className="font-semibold">{w.onSite ? 'Você está no local' : 'Visita'}</h3>
          {w.visits.length > 0 && (
            <ul className="text-sm text-ink-muted">
              {w.visits.slice(0, 3).map((v, i) => (
                <li key={i}>Chegou {formatDateTimeBR(v.arrivedAt)}{v.leftAt ? ` · saiu ${formatDateTimeBR(v.leftAt)} (${formatDuration(Date.parse(v.leftAt) - Date.parse(v.arrivedAt))})` : ' · no local'}</li>
              ))}
            </ul>
          )}
          {w.onSite ? <button type="button" disabled={busy} className={secondary} onClick={() => act('leave')}>Saí do local</button> : <button type="button" disabled={busy} className={secondary} onClick={() => act('arrive')}>Cheguei ao local</button>}
          <p className="text-xs text-ink-muted">Só o horário é registrado. Sua localização não é coletada.</p>
        </section>
      )}

      {w.status === 'scheduled' && <button type="button" disabled={busy} className={primary} onClick={() => act('start')}>Iniciar o serviço</button>}
      {(w.status === 'on_hold' || w.status === 'rejected') && <button type="button" disabled={busy} className={primary} onClick={() => act('resume')}>Retomar o serviço</button>}

      {w.status === 'in_progress' && (
        <>
          {w.checklist.length > 0 && (
            <fieldset className="space-y-1 rounded-xl border border-ink-muted/20 bg-surface p-4">
              <legend className="px-1 text-sm font-semibold">Checklist</legend>
              {w.checklist.map((c, i) => <Checkbox key={c.text} label={c.text} checked={c.done} disabled={busy} onChange={(e) => toggle(i, e.target.checked)} />)}
            </fieldset>
          )}
          <form onSubmit={complete} noValidate className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4">
            <label htmlFor="warranty" className="block text-sm font-medium">Garantia do serviço (dias)</label>
            <input id="warranty" name="warrantyDays" defaultValue="0" inputMode="numeric" className={input} />
            <button disabled={busy} className={primary}>Concluir o serviço</button>
          </form>
          <form onSubmit={hold} noValidate className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4">
            <label htmlFor="reason" className="block text-sm font-medium">Motivo para pausar</label>
            <input id="reason" name="reason" className={input} />
            <button disabled={busy} className={secondary}>Pausar</button>
          </form>
        </>
      )}

      {w.status !== 'completed' && (
        <form onSubmit={note} noValidate className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <label htmlFor="note" className="block text-sm font-medium">Registrar uma observação</label>
          <input id="note" name="note" className={input} />
          <button disabled={busy} className={secondary}>Registrar</button>
        </form>
      )}
      {w.status === 'completed' && <p className="rounded-lg bg-success/10 p-3 text-sm"><span aria-hidden="true">✓ </span>Serviço concluído. Aguardando a aceitação da administração.</p>}

      <section aria-labelledby="hist">
        <h3 id="hist" className="mb-2 font-semibold">Andamento</h3>
        <ul className="space-y-1 text-sm">
          {w.notes.map((n, i) => <li key={i}><span className="text-ink-muted">{formatDateTimeBR(n.at)} · {n.actor ?? 'Você'}:</span> {n.text ?? describeWorkOrderEvent({ kind: n.kind })}</li>)}
          {w.notes.length === 0 && <li className="text-ink-muted">Sem registros ainda.</li>}
        </ul>
      </section>
    </div>
  );
}
