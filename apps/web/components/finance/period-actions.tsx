'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ChargeView, PeriodPreview } from '@s3c/contracts';
import { Alert, Field, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { ChargeBadge, brl, day } from './common';

/** Aprovar, emitir (em lotes), fechar e agir em cada cobrança. */
export function PeriodActions({ preview, charges, connected }: { preview: PeriodPreview; charges: ChargeView[]; connected: boolean }) {
  const router = useRouter();
  const p = preview.period;
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: string; action: 'cancel' | 'manual-payment' } | null>(null);

  async function run(path: string, ok: string) {
    setBusy(true);
    const r = await bff('POST', path);
    setBusy(false);
    setMsg(r.ok ? { kind: 'success', text: ok } : { kind: 'error', text: r.error.message });
    router.refresh();
  }
  async function issueAll() {
    setBusy(true);
    let issued = 0;
    let failed = 0;
    for (let i = 0; i < 100; i++) {
      const r = await bff<{ issued: number; failed: number; remaining: number }>('POST', `finance/periods/${p.id}/issue`);
      if (!r.ok) {
        setMsg({ kind: 'error', text: r.error.message });
        break;
      }
      issued += r.data.issued;
      failed += r.data.failed;
      setMsg({ kind: 'success', text: `Emitindo… ${issued} emitidas, ${failed} com falha, ${r.data.remaining} na fila` });
      if (r.data.remaining === 0 || r.data.issued === 0) break;
    }
    setBusy(false);
    router.refresh();
  }
  async function act(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!open) return;
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
    setBusy(true);
    const r = await bff('POST', `finance/charges/${open.id}/${open.action}`, { reason });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.fields?.reason ?? r.error.message });
    setOpen(null);
    setMsg({ kind: 'success', text: open.action === 'cancel' ? 'Cobrança cancelada.' : 'Baixa manual registrada.' });
    router.refresh();
  }

  const queued = p.charges.total - p.charges.issued;
  return (
    <div className="space-y-6">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {p.status === 'draft' && (
        <section aria-labelledby="rateio" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
          <h2 id="rateio" className="mb-2 text-lg font-semibold">
            Conferência do rateio
          </h2>
          {preview.problems.length > 0 && (
            <Alert kind="error">
              <ul className="list-disc pl-5">
                {preview.problems.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </Alert>
          )}
          <p className="my-2 text-sm">
            {preview.lines.length} unidades · soma {brl(preview.sumCents)} de {brl(p.totalCents)}
          </p>
          <div className="max-h-80 overflow-auto rounded-lg border border-ink-muted/20">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Parcela de cada unidade</caption>
              <thead className="sticky top-0 bg-surface">
                <tr>
                  <th scope="col" className="p-2">Unidade</th>
                  <th scope="col" className="p-2">Responsável</th>
                  <th scope="col" className="p-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.slice(0, 300).map((l) => (
                  <tr key={l.unitId} className="border-t border-ink-muted/15">
                    <td className="p-2">{l.label}</td>
                    <td className="p-2">{l.payerName ?? '—'}{l.payerName && !l.payerHasCpf ? ' (sem CPF)' : ''}</td>
                    <td className="p-2 text-right tabular-nums">{brl(l.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className={`${buttonPrimary} mt-4`} disabled={!preview.canApprove || busy} onClick={() => run(`finance/periods/${p.id}/approve`, 'Competência aprovada. Agora emita os boletos.')}>
            Aprovar rateio
          </button>
        </section>
      )}
      {(p.status === 'approved' || p.status === 'issuing') && (
        <section className="rounded-xl border border-ink-muted/20 bg-surface p-4">
          <p className="mb-3 text-sm">
            {p.charges.issued} de {p.charges.total} emitidas{p.charges.failed ? `, ${p.charges.failed} com falha` : ''}.
          </p>
          {!connected && <Alert kind="info">Conecte a conta do Asaas em Financeiro para emitir.</Alert>}
          <button className={buttonPrimary} disabled={busy || !connected} onClick={issueAll}>
            {queued === p.charges.total ? 'Emitir boletos' : 'Emitir restantes'}
          </button>
        </section>
      )}
      {p.status === 'issued' && (
        <button className={buttonSecondary} disabled={busy || p.charges.open > 0} onClick={() => run(`finance/periods/${p.id}/close`, 'Competência fechada.')}>
          Fechar competência{p.charges.open > 0 ? ` (${p.charges.open} em aberto)` : ''}
        </button>
      )}
      {charges.length > 0 && (
        <section aria-labelledby="cobrancas">
          <h2 id="cobrancas" className="mb-2 text-lg font-semibold">
            Cobranças
          </h2>
          <ul className="space-y-2">
            {charges.map((c) => (
              <li key={c.id} className="rounded-xl border border-ink-muted/20 bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    {c.unitLabel} · {c.payerName}
                  </p>
                  <ChargeBadge status={c.status} />
                </div>
                <p className="text-sm text-ink-muted">
                  {brl(c.amountCents)} · vence {day(c.dueDate)}
                  {c.paidVia === 'manual' ? ' · baixa manual' : ''}
                  {c.issueStatus === 'failed' ? ` · falha na emissão: ${c.issueError}` : c.issueStatus === 'queued' ? ' · na fila' : ''}
                </p>
                {(c.status === 'pending' || c.status === 'overdue') && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className={buttonSecondary} onClick={() => setOpen({ id: c.id, action: 'manual-payment' })}>
                      Dar baixa manual
                    </button>
                    <button className={buttonSecondary} onClick={() => setOpen({ id: c.id, action: 'cancel' })}>
                      Cancelar
                    </button>
                  </div>
                )}
                {open?.id === c.id && (
                  <form onSubmit={act} noValidate className="mt-3 flex flex-wrap items-end gap-2">
                    <Field name="reason" label={open.action === 'cancel' ? 'Motivo do cancelamento' : 'Como foi pago? (mín. 10 caracteres)'} className="min-w-[14rem] flex-1" autoFocus />
                    <button className={buttonPrimary} disabled={busy}>
                      Confirmar
                    </button>
                    <button type="button" className={buttonSecondary} onClick={() => setOpen(null)}>
                      Voltar
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
