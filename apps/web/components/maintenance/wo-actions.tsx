'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { APPROVAL_LEVEL_LABELS, type WorkOrderDetail } from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { parseReais } from '@/lib/money';
import { brl, day } from './common';

type Option = { id: string; name: string };

/** Ações da OS. O servidor diz quais valem agora (`actions`); a tela só mostra essas. */
export function WoActions({ wo, suppliers }: { wo: WorkOrderDetail; suppliers: Option[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [needOverride, setNeedOverride] = useState(false);
  const [items, setItems] = useState(wo.checklist);
  const can = (a: string) => wo.actions.includes(a);

  async function post(path: string, body?: unknown, ok = 'Feito.') {
    setBusy(true);
    const r = await bff('POST', `maintenance/work-orders/${wo.id}/${path}`, body);
    setBusy(false);
    if (!r.ok) {
      if (/bloqueado/i.test(r.error.message)) setNeedOverride(true);
      setMsg({ kind: 'error', text: r.error.fields ? Object.values(r.error.fields)[0]! : r.error.message });
      return false;
    }
    setMsg({ kind: 'success', text: ok });
    router.refresh();
    return true;
  }
  const form = (fn: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(new FormData(e.currentTarget));
  };
  const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  const Block = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
  const inline = 'flex flex-wrap items-end gap-2';
  const level = wo.requirement?.level;

  return (
    <div className="space-y-4">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

      {(can('add_quote') || wo.quotes.length > 0) && (
        <Block title={`Cotações (${wo.quotes.length})`}>
          {wo.quotes.length > 0 && (
            <div className="mb-3 overflow-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Cotações recebidas, da menor para a maior</caption>
                <thead>
                  <tr>
                    <th scope="col" className="p-2">Fornecedor</th>
                    <th scope="col" className="p-2">Valor</th>
                    <th scope="col" className="p-2">Prazo</th>
                    <th scope="col" className="p-2">Válida até</th>
                    <th scope="col" className="p-2"><span className="sr-only">Escolha</span></th>
                  </tr>
                </thead>
                <tbody>
                  {wo.quotes.map((q) => (
                    <tr key={q.id} className="border-t border-ink-muted/15">
                      <th scope="row" className="p-2 font-medium">{q.supplierName}</th>
                      <td className="p-2 tabular-nums">{brl(q.amountCents)}</td>
                      <td className="p-2">{q.deadlineDays} dias</td>
                      <td className="p-2">{day(q.validUntil)}</td>
                      <td className="p-2">
                        {q.selected ? (
                          <span className="font-semibold text-success"><span aria-hidden="true">✓ </span>Escolhida</span>
                        ) : can('select_quote') ? (
                          <button className={buttonSecondary} disabled={busy} onClick={() => post('select-quote', { quoteId: q.id }, 'Cotação escolhida.')}>
                            Escolher
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {can('add_quote') && (
            <form
              noValidate
              className="grid gap-2 sm:grid-cols-4"
              onSubmit={form((f) => {
                void post('quotes', { supplierId: s(f, 'supplier'), amountCents: parseReais(s(f, 'amount')), deadlineDays: Number(s(f, 'days')), validUntil: s(f, 'valid'), notes: null }, 'Cotação registrada.');
              })}
            >
              <SelectField name="supplier" label="Fornecedor">
                <option value="">Escolha…</option>
                {suppliers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </SelectField>
              <Field name="amount" label="Valor (R$)" inputMode="decimal" />
              <Field name="days" label="Prazo (dias)" type="number" min={1} max={365} inputMode="numeric" />
              <Field name="valid" label="Válida até" type="date" />
              <div className="sm:col-span-4">
                <button className={buttonSecondary} disabled={busy}>
                  Adicionar cotação
                </button>
              </div>
            </form>
          )}
        </Block>
      )}

      {can('submit') && (
        <Block title="Enviar para aprovação">
          {wo.blockers.length > 0 && (
            <Alert kind="info">
              <ul className="list-disc pl-5">{wo.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </Alert>
          )}
          <form className={`${inline} mt-2`} noValidate onSubmit={form((f) => { const v = s(f, 'estimate'); void post('submit', v ? { estimatedCents: parseReais(v) } : {}, 'Enviada para aprovação.'); })}>
            {!wo.quotes.some((q) => q.selected) && <Field name="estimate" label="Valor estimado (R$)" inputMode="decimal" defaultValue={wo.estimatedCents ? (wo.estimatedCents / 100).toFixed(2).replace('.', ',') : ''} />}
            <button className={buttonPrimary} disabled={busy}>
              Enviar para aprovação
            </button>
          </form>
        </Block>
      )}

      {can('approve') && (
        <Block title="Aprovar">
          <p className="mb-2 text-sm text-ink-muted">
            {wo.estimatedCents !== null ? `Valor ${brl(wo.estimatedCents)}. Nível exigido: ${level ? APPROVAL_LEVEL_LABELS[level] : '—'}.` : 'OS preventiva sem valor definido.'}
          </p>
          <form className="grid gap-2" noValidate onSubmit={form((f) => { void post('approve', { note: s(f, 'note') || null, overrideBlockedSupplier: s(f, 'override') || undefined }, 'OS aprovada.'); })}>
            {(level === 'council' || level === 'assembly') && <Field name="note" label={level === 'council' ? 'Aprovação do conselho (ata ou mensagem)' : 'Ata da assembleia que aprovou'} />}
            {needOverride && <Field name="override" label="Liberar fornecedor bloqueado: explique (mín. 10 caracteres)" />}
            <div>
              <button className={buttonPrimary} disabled={busy}>
                Aprovar OS
              </button>
            </div>
          </form>
        </Block>
      )}
      {can('back_to_quotes') && !can('approve') && <p className="text-sm text-ink-muted">Aguardando o síndico aprovar.</p>}

      {can('schedule') && (
        <Block title="Agendar">
          <form className="grid gap-2 sm:grid-cols-2" noValidate onSubmit={form((f) => { const when = s(f, 'when'); void post('schedule', { supplierId: s(f, 'supplier'), scheduledFor: when ? new Date(when).toISOString() : '', overrideBlockedSupplier: s(f, 'override') || undefined }, 'OS agendada.'); })}>
            <SelectField name="supplier" label="Fornecedor" defaultValue={wo.supplierId ?? ''}>
              <option value="">Escolha…</option>
              {suppliers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </SelectField>
            <Field name="when" type="datetime-local" label="Data e hora da visita" />
            {needOverride && <Field className="sm:col-span-2" name="override" label="Liberar fornecedor bloqueado: explique (mín. 10 caracteres)" />}
            <div className="sm:col-span-2">
              <button className={buttonPrimary} disabled={busy}>
                Agendar
              </button>
            </div>
          </form>
        </Block>
      )}

      {can('update_checklist') && items.length > 0 && (
        <Block title="Checklist">
          <ul className="space-y-1">
            {items.map((c, i) => (
              <li key={c.text}>
                <label className="flex min-h-[44px] items-center gap-3 text-sm">
                  <input type="checkbox" className="h-5 w-5 accent-primary focus-visible:ring-2 focus-visible:ring-accent" checked={c.done} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} />
                  {c.text}
                </label>
              </li>
            ))}
          </ul>
          <button className={`${buttonSecondary} mt-2`} disabled={busy} onClick={() => post('checklist', { items }, 'Checklist salvo.')}>
            Salvar checklist
          </button>
        </Block>
      )}

      <div className="flex flex-wrap gap-2">
        {can('start') && <button className={buttonPrimary} disabled={busy} onClick={() => post('start', undefined, 'Execução iniciada.')}>Iniciar execução</button>}
        {can('resume') && <button className={buttonPrimary} disabled={busy} onClick={() => post('resume', undefined, 'Execução retomada.')}>Retomar</button>}
      </div>

      {can('complete') && (
        <Block title="Concluir">
          <form className={inline} noValidate onSubmit={form((f) => { void post('complete', { warrantyDays: Number(s(f, 'warranty') || 0) }, 'OS concluída. Aguarda o aceite.'); })}>
            <Field name="warranty" label="Garantia (dias)" type="number" min={0} max={3650} inputMode="numeric" defaultValue={0} />
            <button className={buttonPrimary} disabled={busy}>
              Concluir serviço
            </button>
          </form>
        </Block>
      )}

      {can('accept') && (
        <Block title="Aceite do serviço">
          <form className="grid gap-2 sm:grid-cols-3" noValidate onSubmit={form((f) => { void post('accept', { rating: Number(s(f, 'rating')), comment: s(f, 'comment') || null }, wo.ticketProtocol ? 'Serviço aceito. O chamado foi marcado como resolvido.' : 'Serviço aceito.'); })}>
            <SelectField name="rating" label="Nota do fornecedor" defaultValue="5">
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} de 5
                </option>
              ))}
            </SelectField>
            <Field className="sm:col-span-2" name="comment" label="Comentário (opcional)" />
            <div className="sm:col-span-3">
              <button className={buttonPrimary} disabled={busy}>
                Aceitar serviço
              </button>
            </div>
          </form>
        </Block>
      )}

      {(can('hold') || can('reject') || can('cancel')) && (
        <div className="grid gap-3 sm:grid-cols-3">
          {can('hold') && <ReasonForm label="Pôr em espera" field="Motivo da espera" onSubmit={(r) => post('hold', { reason: r }, 'OS em espera.')} />}
          {can('reject') && <ReasonForm label="Recusar serviço" field="O que precisa ser refeito" onSubmit={(r) => post('reject', { reason: r }, 'Serviço recusado. O fornecedor deve refazer.')} />}
          {can('cancel') && <ReasonForm label="Cancelar OS" field="Motivo do cancelamento" onSubmit={(r) => post('cancel', { reason: r }, 'OS cancelada.')} />}
        </div>
      )}
    </div>
  );
}

function ReasonForm({ label, field, onSubmit }: { label: string; field: string; onSubmit: (reason: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <form
      noValidate
      className="space-y-2 rounded-xl border border-ink-muted/20 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(String(new FormData(e.currentTarget).get('reason') ?? '').trim());
      }}
    >
      <Field name="reason" label={`${field} (mín. 10 caracteres)`} autoFocus />
      <div className="flex gap-2">
        <button className={buttonPrimary}>{label}</button>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
          Voltar
        </button>
      </div>
    </form>
  );
}
