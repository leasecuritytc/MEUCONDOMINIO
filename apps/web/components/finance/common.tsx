import { CHARGE_STATUS_LABELS, PERIOD_STATUS_LABELS, formatBRL, cents, type ChargeStatus, type PeriodStatus } from '@s3c/contracts';

export const brl = (n: number) => formatBRL(cents(n));
export const day = (d: string) => d.split('-').reverse().join('/');

/** Estado com ícone e texto: nunca só a cor. */
export function ChargeBadge({ status }: { status: ChargeStatus }) {
  const paid = status === 'received' || status === 'received_late' || status === 'confirmed';
  const bad = status === 'overdue';
  const tone = paid ? 'bg-success/15 text-success' : bad ? 'bg-danger/15 text-danger' : 'bg-ink-muted/15 text-ink';
  const icon = paid ? '✓ ' : bad ? '⚠ ' : '';
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      {CHARGE_STATUS_LABELS[status]}
    </span>
  );
}

export function PeriodBadge({ status }: { status: PeriodStatus }) {
  return <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold text-ink">{PERIOD_STATUS_LABELS[status]}</span>;
}

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
    </div>
  );
}
