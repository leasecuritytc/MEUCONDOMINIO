'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  MANUAL_STATUSES,
  MESSAGE_AUDIENCE_LABELS,
  SANCTION_LEVELS,
  SANCTION_LEVEL_LABELS,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
  cents,
  decisionSchema,
  defenseSchema,
  formatBRL,
  ratingSchema,
  sanctionInputSchema,
  triageSchema,
  type MessageAudience,
  type SanctionView,
  type TicketDetailResponse,
  type TicketManagementView,
  type TicketMessageView,
  type TicketReporterView,
  type TicketRespondentView,
} from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';
import { PriorityText, SlaBadge, StatusBadge, formatDateTime, formatDay } from './badges';

const parseBRL = (v: string) => {
  const n = Number(v.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : NaN;
};

/** Chamado aberto: a tela muda conforme o papel que o servidor devolveu. */
export function TicketDetail({ data, created }: { data: TicketDetailResponse; created: string | null }) {
  return (
    <div className="space-y-6">
      {created && <Alert kind="success">Chamado #{created} registrado. Você acompanha o andamento por aqui.</Alert>}
      {data.role === 'respondent' ? <RespondentPanel view={data.view} /> : <ReporterOrManagement role={data.role} view={data.view} />}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ReporterOrManagement({ role, view }: { role: 'reporter' | 'management'; view: TicketReporterView | TicketManagementView }) {
  const m = role === 'management' ? (view as TicketManagementView) : null;
  return (
    <>
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-muted">#{view.protocol}</span>
          <StatusBadge status={view.status} />
          {m && <SlaBadge state={view.slaState} />}
          <span className="rounded-full border border-ink-muted/30 px-2.5 py-0.5 text-xs text-ink-muted">{TICKET_TYPE_LABELS[view.type]}</span>
        </div>
        <h1 className="text-2xl font-semibold">{view.title}</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {view.category} · aberto em {formatDateTime(view.createdAt)}
          {view.occurredAt ? ` · fato em ${formatDateTime(view.occurredAt)}` : ''}
          {m && ` · `}
          {m && <PriorityText priority={view.priority} />}
        </p>
        {m && view.type !== 'complaint_neighbor' && view.status !== 'resolved' && view.status !== 'closed' && view.status !== 'dismissed' && (
          <Link
            href={`/manutencao/ordens/nova?chamado=${view.id}&titulo=${encodeURIComponent(view.title)}`}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Abrir ordem de serviço
          </Link>
        )}
      </header>

      <Section title="O que foi relatado">
        <p className="whitespace-pre-line">{view.description}</p>
        {view.respondentUnitLabel && <p className="mt-2 text-sm text-ink-muted">Unidade reclamada: {view.respondentUnitLabel}</p>}
        {m && (
          <p className="mt-2 text-sm">
            <strong>Autor:</strong> {view.anonymous ? 'Anônimo (sugestão sem identificação)' : `${m.reporterName ?? '—'}${m.reporterUnitLabel ? ` · ${m.reporterUnitLabel}` : ''}`}
            <span className="block text-xs text-ink-muted">Sigiloso: a unidade reclamada nunca vê esta informação.</span>
          </p>
        )}
        {m && m.recurrence12m > 0 && (
          <p className="mt-2 rounded-lg bg-warning/20 p-2 text-sm">
            <span aria-hidden="true">🔁 </span>Reincidência: {m.recurrence12m} {m.recurrence12m === 1 ? 'outro chamado' : 'outros chamados'} contra esta unidade, na mesma categoria, em 12 meses.
          </p>
        )}
        {m && m.related.length > 0 && (
          <p className="mt-2 text-sm">
            Em aberto sobre o mesmo assunto: {m.related.map((r) => (
              <a key={r.id} href={`/chamados/${r.id}`} className="mr-2 text-primary underline">
                #{r.protocol}
              </a>
            ))}
          </p>
        )}
      </Section>

      {m ? <ManagementPanel v={m} /> : <ReporterPanel v={view as TicketReporterView} />}

      <Section title="Linha do tempo">
        <ol className="space-y-2 text-sm">
          {view.events.map((e, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span>{e.label}</span>
              <span className="shrink-0 text-ink-muted">{formatDateTime(e.at)}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Conversation ticketId={view.id} messages={m ? m.allMessages : view.messages} closed={view.status === 'dismissed' || view.status === 'closed'} management={Boolean(m)} hasSanction={Boolean(m && m.sanctions.length)} />
    </>
  );
}

function Conversation({
  ticketId,
  messages,
  closed,
  management,
  hasSanction,
  respondent = false,
}: {
  ticketId: string;
  messages: (TicketMessageView & { audience?: MessageAudience })[];
  closed: boolean;
  management: boolean;
  hasSanction: boolean;
  respondent?: boolean;
}) {
  const router = useRouter();
  const [audience, setAudience] = useState<MessageAudience>('reporter');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const audiences: MessageAudience[] = hasSanction ? ['reporter', 'respondent', 'internal'] : ['reporter', 'internal'];
  const sideLabel = (m: TicketMessageView) => (m.mine ? 'Você' : m.side === 'management' ? 'Administração' : m.side === 'reporter' ? 'Autor' : 'Unidade reclamada');

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = String(new FormData(form).get('body') ?? '').trim();
    if (!body) return setError('Escreva a mensagem');
    setBusy(true);
    const r = await bff('POST', `tickets/${ticketId}/messages`, management ? { body, audience } : { body });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setError(null);
    form.reset();
    router.refresh();
  }

  return (
    <Section title="Conversa">
      {messages.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhuma mensagem ainda.</p>
      ) : (
        <ul className="mb-4 space-y-3" aria-live="polite">
          {messages.map((m) => (
            <li key={m.id} className={`rounded-lg p-3 text-sm ${m.audience === 'internal' ? 'border border-dashed border-ink-muted/40 bg-ink-muted/5' : m.mine ? 'bg-primary/10' : 'bg-ink-muted/10'}`}>
              <p className="mb-1 text-xs text-ink-muted">
                {sideLabel(m)} · {formatDateTime(m.at)}
                {management && m.audience && ` · para ${MESSAGE_AUDIENCE_LABELS[m.audience]}`}
              </p>
              <p className="whitespace-pre-line">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
      {closed ? (
        <p className="text-sm text-ink-muted">Chamado encerrado.</p>
      ) : (
        <form onSubmit={send} noValidate className="space-y-3">
          {error && <Alert kind="error">{error}</Alert>}
          {management && (
            <SelectField name="audience" label="Enviar para" value={audience} onChange={(e) => setAudience(e.target.value as MessageAudience)}>
              {audiences.map((a) => (
                <option key={a} value={a}>
                  {MESSAGE_AUDIENCE_LABELS[a]}
                </option>
              ))}
            </SelectField>
          )}
          <div>
            <label htmlFor="body" className="mb-1 block text-sm font-medium">
              Mensagem
            </label>
            <textarea id="body" name="body" rows={3} className={`${inputClass} h-auto border-ink-muted/30 py-3`} />
          </div>
          <button type="submit" disabled={busy} className={buttonPrimary}>
            {busy ? 'Enviando…' : management ? `Enviar para ${MESSAGE_AUDIENCE_LABELS[audience]}` : respondent ? 'Enviar à administração' : 'Enviar'}
          </button>
        </form>
      )}
    </Section>
  );
}

function ReporterPanel({ v }: { v: TicketReporterView }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const LABELS = ['Muito ruim', 'Ruim', 'Regular', 'Bom', 'Muito bom'];

  async function rate() {
    const p = ratingSchema.safeParse({ rating, comment: comment || undefined });
    if (!p.success) return setError(p.error.issues[0]!.message);
    setBusy(true);
    const r = await bff('POST', `tickets/${v.id}/rate`, p.data);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }
  async function reopen() {
    setBusy(true);
    const r = await bff('POST', `tickets/${v.id}/reopen`, {});
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }

  return (
    <Section title="Situação">
      <p className="text-sm">
        {v.outcome === 'dismissed' ? `Arquivado pela administração. Motivo: ${v.dismissalReason}` : v.outcome === 'handled_by_management' ? 'Tratada pela administração.' : TICKET_STATUS_LABELS[v.status]}
      </p>
      {error && (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      )}
      {v.canRate && (
        <fieldset className="mt-4">
          <legend className="mb-1 text-sm font-medium">Como foi o atendimento?</legend>
          <div role="radiogroup" className="flex flex-wrap gap-2">
            {LABELS.map((l, i) => (
              <label key={l} className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm focus-within:ring-2 focus-within:ring-accent ${rating === i + 1 ? 'border-primary bg-primary/10' : 'border-ink-muted/30'}`}>
                <input type="radio" name="rating" className="accent-primary" checked={rating === i + 1} onChange={() => setRating(i + 1)} />
                <span aria-hidden="true">{'★'.repeat(i + 1)}</span> {l}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <Field name="comment" label="Comentário (opcional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
          <button type="button" className={`${buttonPrimary} mt-3`} disabled={busy} onClick={rate}>
            Enviar avaliação
          </button>
        </fieldset>
      )}
      {v.rating !== null && <p className="mt-3 text-sm">Sua avaliação: {v.rating} de 5</p>}
      {v.canReopen && (
        <button type="button" className={`${buttonSecondary} mt-3`} disabled={busy} onClick={reopen}>
          Reabrir chamado
        </button>
      )}
    </Section>
  );
}

function SanctionCard({ s, onDecide }: { s: SanctionView; onDecide?: (decision: 'upheld' | 'revoked') => void }) {
  const pastDeadline = new Date().toISOString().slice(0, 10) > s.defenseDeadline;
  return (
    <li className="rounded-lg border border-ink-muted/20 p-3 text-sm">
      <p className="font-semibold">
        {SANCTION_LEVEL_LABELS[s.level]}
        {s.fineCents !== null && ` · ${formatBRL(cents(s.fineCents))}`}
      </p>
      <p className="text-ink-muted">
        {s.ruleArticle} · prazo de defesa até {formatDay(s.defenseDeadline)}
      </p>
      <p className="mt-1 whitespace-pre-line">{s.summary}</p>
      {s.defenseText && (
        <p className="mt-2 rounded bg-ink-muted/10 p-2">
          <strong>Defesa ({formatDateTime(s.defenseAt)}):</strong> {s.defenseText}
        </p>
      )}
      {s.decision ? (
        <p className="mt-2 font-medium">
          Decisão: {s.decision === 'upheld' ? 'mantida' : 'revogada'}
          {s.billingPending && ' · multa aguardando cobrança no financeiro'}
          {s.decisionNote ? ` · ${s.decisionNote}` : ''}
        </p>
      ) : (
        onDecide &&
        (s.defenseAt || pastDeadline ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={buttonPrimary} onClick={() => onDecide('upheld')}>
              Manter sanção
            </button>
            <button type="button" className={buttonSecondary} onClick={() => onDecide('revoked')}>
              Revogar
            </button>
          </div>
        ) : (
          <p className="mt-2 text-ink-muted">Aguardando a defesa ou o fim do prazo para decidir.</p>
        ))
      )}
    </li>
  );
}

function ManagementPanel({ v }: { v: TicketManagementView }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [level, setLevel] = useState<(typeof SANCTION_LEVELS)[number]>('informal_notice');

  async function call(path: string, body: unknown) {
    setBusy(true);
    const r = await bff('POST', path, body);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      setBanner(r.error.message);
      return false;
    }
    setBanner(null);
    setErrors({});
    router.refresh();
    return true;
  }

  async function triage(decision: 'accept' | 'dismiss', e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const f = e ? new FormData(e.currentTarget) : null;
    const v2 = validate(triageSchema, { decision, priority: (f?.get('priority') as string) || undefined, reason: (f?.get('reason') as string) || undefined });
    if (!v2.ok) return setErrors(v2.errors);
    await call(`tickets/${v.id}/triage`, v2.data);
  }

  async function sanction(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fine = String(f.get('fine') ?? '');
    const v2 = validate(sanctionInputSchema, { level, ruleArticle: f.get('ruleArticle'), summary: f.get('summary'), fineCents: level === 'fine' ? parseBRL(fine) : null });
    if (!v2.ok) return setErrors(v2.errors);
    if (await call(`tickets/${v.id}/sanctions`, v2.data)) e.currentTarget.reset();
  }

  async function decide(id: string, decision: 'upheld' | 'revoked') {
    const p = decisionSchema.safeParse({ decision });
    if (p.success) await call(`sanctions/${id}/decide`, p.data);
  }

  const finished = v.status === 'dismissed' || v.status === 'closed';
  return (
    <Section title="Tratativa da administração">
      {banner && (
        <div className="mb-3">
          <Alert kind="error">{banner}</Alert>
        </div>
      )}
      {v.status === 'open' && (
        <div className="space-y-3">
          <p className="text-sm">Triagem: aceite para análise ou arquive com um motivo (o autor recebe o motivo).</p>
          <form onSubmit={(e) => triage('accept', e)} noValidate className="flex flex-wrap items-end gap-3">
            <SelectField name="priority" label="Prioridade" defaultValue={v.priority}>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {TICKET_PRIORITY_LABELS[p]}
                </option>
              ))}
            </SelectField>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              Aceitar e assumir
            </button>
            <button type="button" className={buttonSecondary} onClick={() => setDismissing((d) => !d)}>
              Arquivar…
            </button>
          </form>
          {dismissing && (
            <form onSubmit={(e) => triage('dismiss', e)} noValidate className="space-y-3">
              <Field name="reason" label="Motivo do arquivamento (enviado ao autor)" error={errors.reason} />
              <button type="submit" disabled={busy} className={buttonSecondary}>
                Confirmar arquivamento
              </button>
            </form>
          )}
        </div>
      )}

      {v.status !== 'open' && !finished && (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField label="Mudar situação" value="" onChange={(e) => e.target.value && call(`tickets/${v.id}/status`, { status: e.target.value })}>
            <option value="">Escolha…</option>
            {MANUAL_STATUSES.filter((s) => s !== v.status).map((s) => (
              <option key={s} value={s}>
                {TICKET_STATUS_LABELS[s]}
              </option>
            ))}
          </SelectField>
          {v.assignedName && <p className="pb-3 text-sm text-ink-muted">Responsável: {v.assignedName}</p>}
        </div>
      )}
      {v.status === 'resolved' && <p className="mt-2 text-sm text-ink-muted">Aguardando a avaliação do autor (ele pode reabrir por 7 dias). Você também pode encerrar.</p>}

      {v.type === 'complaint_neighbor' && v.status !== 'open' && (
        <div className="mt-5 space-y-4 border-t border-ink-muted/15 pt-4">
          <h3 className="font-semibold">Sanções (aviso amigável → advertência → multa)</h3>
          {v.sanctions.length > 0 && (
            <ul className="space-y-3">
              {v.sanctions.map((s) => (
                <SanctionCard key={s.id} s={s} onDecide={(d) => decide(s.id, d)} />
              ))}
            </ul>
          )}
          {!finished && (
            <form onSubmit={sanction} noValidate className="space-y-3 rounded-lg bg-ink-muted/5 p-3">
              <p className="text-sm font-medium">Nova sanção. O texto vai à unidade reclamada: não cite o autor.</p>
              <SelectField name="level" label="Nível" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
                {SANCTION_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {SANCTION_LEVEL_LABELS[l]}
                  </option>
                ))}
              </SelectField>
              <Field name="ruleArticle" label="Artigo do regimento" error={errors.ruleArticle} />
              <div>
                <label htmlFor="summary" className="mb-1 block text-sm font-medium">
                  Resumo do fato (aprovado pelo síndico)
                </label>
                <textarea id="summary" name="summary" rows={3} aria-invalid={Boolean(errors.summary)} className={`${inputClass} h-auto py-3 ${errors.summary ? 'border-danger' : 'border-ink-muted/30'}`} />
                {errors.summary && <p role="alert" className="text-sm text-danger">{errors.summary}</p>}
              </div>
              {level === 'fine' && <Field name="fine" label="Valor da multa (R$)" inputMode="decimal" placeholder="250,00" error={errors.fineCents} />}
              <p className="text-xs text-ink-muted">A unidade tem 5 dias úteis para apresentar defesa.</p>
              <button type="submit" disabled={busy} className={buttonPrimary}>
                Aplicar sanção
              </button>
            </form>
          )}
        </div>
      )}
    </Section>
  );
}

function RespondentPanel({ view }: { view: TicketRespondentView }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = view.sanction;

  async function defend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(defenseSchema, { text: new FormData(e.currentTarget).get('text') });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    const r = await bff('POST', `sanctions/${s.id}/defense`, v.data);
    setBusy(false);
    if (!r.ok) return setBanner(r.error.message);
    router.refresh();
  }

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold">{SANCTION_LEVEL_LABELS[s.level]} para a sua unidade</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Assunto: {view.category}
          {view.occurredAt ? ` · fato em ${formatDateTime(view.occurredAt)}` : ''}
        </p>
      </header>
      <Section title="O que a administração registrou">
        <p className="whitespace-pre-line">{s.summary}</p>
        <p className="mt-2 text-sm text-ink-muted">Base: {s.ruleArticle}</p>
        {s.fineCents !== null && <p className="mt-2 font-semibold">Valor da multa: {formatBRL(cents(s.fineCents))}</p>}
        <p className="mt-2 text-sm">
          Prazo para defesa: <strong>{formatDay(s.defenseDeadline)}</strong>
        </p>
        {s.decision && <p className="mt-2 font-medium">Decisão da administração: {s.decision === 'upheld' ? 'sanção mantida' : 'sanção revogada'}</p>}
      </Section>
      <Section title="Sua defesa">
        {s.defenseText ? (
          <p className="whitespace-pre-line text-sm">
            <span className="text-ink-muted">Enviada em {formatDateTime(s.defenseAt)}:</span> {s.defenseText}
          </p>
        ) : view.canDefend ? (
          <form onSubmit={defend} noValidate className="space-y-3">
            {banner && <Alert kind="error">{banner}</Alert>}
            <div>
              <label htmlFor="text" className="mb-1 block text-sm font-medium">
                Apresentar defesa
              </label>
              <textarea id="text" name="text" rows={5} aria-invalid={Boolean(errors.text)} className={`${inputClass} h-auto py-3 ${errors.text ? 'border-danger' : 'border-ink-muted/30'}`} />
              {errors.text && <p role="alert" className="text-sm text-danger">{errors.text}</p>}
            </div>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              Enviar defesa
            </button>
          </form>
        ) : (
          <p className="text-sm text-ink-muted">O prazo de defesa terminou.</p>
        )}
      </Section>
      <Conversation ticketId={view.ticketId} messages={view.messages} closed={Boolean(s.decision)} management={false} hasSanction respondent />
    </>
  );
}
