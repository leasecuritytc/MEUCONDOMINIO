import { SLA_STATE_LABELS, TICKET_PRIORITY_LABELS, TICKET_STATUS_LABELS, type SlaState, type TicketPriority, type TicketStatus } from '@s3c/contracts';

export function StatusBadge({ status }: { status: TicketStatus }) {
  const done = status === 'resolved' || status === 'closed';
  const tone = done ? 'bg-success/15 text-success' : status === 'dismissed' ? 'bg-ink-muted/15 text-ink-muted' : 'bg-accent/15 text-ink';
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{TICKET_STATUS_LABELS[status]}</span>;
}

/** SLA com ícone e texto: nunca só a cor. */
export function SlaBadge({ state }: { state: SlaState }) {
  if (state === 'done' || state === 'on_time') return state === 'on_time' ? <span className="text-xs text-ink-muted">✓ {SLA_STATE_LABELS[state]}</span> : null;
  const tone = state === 'overdue' ? 'bg-danger/15 text-danger' : 'bg-warning/25 text-ink';
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{state === 'overdue' ? '⚠ ' : '⏱ '}</span>
      {SLA_STATE_LABELS[state]}
    </span>
  );
}

export function PriorityText({ priority }: { priority: TicketPriority }) {
  return <span className="text-xs text-ink-muted">Prioridade {TICKET_PRIORITY_LABELS[priority].toLowerCase()}</span>;
}

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const formatDateTime = (iso: string | null) => (iso ? fmt.format(new Date(iso)) : '—');
export const formatDay = (day: string) => day.split('-').reverse().join('/');
