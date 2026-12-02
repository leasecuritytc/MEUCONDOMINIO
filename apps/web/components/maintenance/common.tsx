import { DOCUMENT_STATUS_LABELS, WO_STATUS_LABELS, formatBRL, cents, type DocumentStatus, type WorkOrderStatus } from '@s3c/contracts';

export const brl = (n: number) => formatBRL(cents(n));
export const day = (d: string) => d.split('-').reverse().join('/');
export const dateTime = (iso: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

/** Semáforo com ícone e texto: nunca só a cor. */
export function DocBadge({ status, daysLeft }: { status: DocumentStatus; daysLeft?: number }) {
  const tone = status === 'expired' ? 'bg-danger/15 text-danger' : status === 'expiring' ? 'bg-warning/25 text-ink' : 'bg-success/15 text-success';
  const icon = status === 'expired' ? '⚠ ' : status === 'expiring' ? '⏱ ' : '✓ ';
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      {DOCUMENT_STATUS_LABELS[status]}
      {daysLeft !== undefined && status !== 'valid' ? (status === 'expired' ? ` há ${-daysLeft} d` : ` em ${daysLeft} d`) : ''}
    </span>
  );
}

export function WoBadge({ status }: { status: WorkOrderStatus }) {
  const done = status === 'accepted';
  const bad = status === 'rejected' || status === 'cancelled';
  const tone = done ? 'bg-success/15 text-success' : bad ? 'bg-danger/15 text-danger' : 'bg-accent/15 text-ink';
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{WO_STATUS_LABELS[status]}</span>;
}

export function Stat({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={`text-2xl font-semibold ${warn ? 'text-danger' : ''}`}>
        {warn && <span aria-hidden="true">⚠ </span>}
        {value}
      </dd>
    </div>
  );
}

export const navLink = 'flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent hover:border-primary';
