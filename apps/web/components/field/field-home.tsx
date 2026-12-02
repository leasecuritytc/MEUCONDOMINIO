'use client';

import Link from 'next/link';
import { TICKET_PRIORITY_LABELS, WO_STATUS_LABELS, fieldDay, formatDateTimeBR, type AssignedWorkOrder } from '@s3c/contracts';
import { useAssigned } from './use-field';

const SECTIONS = [
  ['onSite', 'No local agora'],
  ['inProgress', 'Em andamento'],
  ['today', 'Hoje'],
  ['late', 'Atrasadas'],
  ['upcoming', 'Próximas visitas'],
  ['waiting', 'Aguardando data'],
  ['done', 'Concluídas (aguardam a administração)'],
] as const;

function Card({ w, pendingN }: { w: AssignedWorkOrder; pendingN: number }) {
  return (
    <li>
      <Link href={`/campo/os?id=${w.id}`} className="block min-h-[64px] rounded-xl border border-ink-muted/20 bg-surface p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <p className="font-medium">OS {w.protocol} · {w.title}</p>
        <p className="text-sm text-ink-muted">
          {WO_STATUS_LABELS[w.status]}
          {w.onSite ? ' · você está no local' : ''}
          {w.assetName ? ` · ${w.assetName}` : ''}
          {w.scheduledFor ? ` · ${formatDateTimeBR(w.scheduledFor)}` : ''}
          {w.priority === 'critical' || w.priority === 'high' ? ` · prioridade ${TICKET_PRIORITY_LABELS[w.priority]}` : ''}
        </p>
        {pendingN > 0 && <p className="mt-1 text-sm"><span aria-hidden="true">⟳ </span>{pendingN} {pendingN === 1 ? 'ação aguarda' : 'ações aguardam'} envio</p>}
      </Link>
    </li>
  );
}

export function FieldHome() {
  const { data, queue, stale, error } = useAssigned<AssignedWorkOrder[]>('maintenance/assigned', 'list');
  if (error) return <p role="alert" className="rounded-lg border border-danger/40 p-3 text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-ink-muted" role="status">Carregando…</p>;
  const day = fieldDay(data);
  const any = data.length > 0;
  return (
    <div className="space-y-5">
      {stale && <p role="status" className="rounded-lg bg-warning/15 px-3 py-2 text-sm"><span aria-hidden="true">⚠ </span>Dados guardados às {new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' }).format(stale)}. Atualizam quando o sinal voltar.</p>}
      {SECTIONS.map(([k, label]) =>
        day[k].length > 0 ? (
          <section key={k} aria-labelledby={`s-${k}`} className="space-y-2">
            <h2 id={`s-${k}`} className="text-base font-semibold">{label} <span className="font-normal text-ink-muted">({day[k].length})</span></h2>
            <ul className="space-y-2">{day[k].map((w) => <Card key={w.id} w={w} pendingN={queue.filter((q) => q.woId === w.id).length} />)}</ul>
          </section>
        ) : null,
      )}
      {!any && <p className="text-sm text-ink-muted">Nenhuma ordem de serviço atribuída a você.</p>}
    </div>
  );
}
