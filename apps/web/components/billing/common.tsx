import { INVOICE_STATUS_LABELS, SUBSCRIPTION_STATUS_LABELS, formatBRL, cents, type InvoiceStatus, type SubscriptionStatus } from '@s3c/contracts';

export const brl = (n: number) => formatBRL(cents(n));
export const day = (d: string) => d.split('-').reverse().join('/');
export const bp = (n: number) => `${(n / 100).toFixed(2).replace('.', ',')}%`;

/** Situação com ícone e texto: nunca só a cor. */
export function SubBadge({ status }: { status: SubscriptionStatus }) {
  const bad = status === 'restricted' || status === 'suspended';
  const warn = status === 'past_due';
  const tone = status === 'active' ? 'bg-success/15 text-success' : bad ? 'bg-danger/15 text-danger' : warn ? 'bg-accent/20 text-ink' : 'bg-ink-muted/15 text-ink';
  const icon = status === 'active' ? '✓ ' : bad || warn ? '⚠ ' : '';
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      {SUBSCRIPTION_STATUS_LABELS[status]}
    </span>
  );
}

export function InvBadge({ status }: { status: InvoiceStatus }) {
  const paid = status === 'paid' || status === 'paid_late';
  const bad = status === 'overdue';
  const tone = paid ? 'bg-success/15 text-success' : bad ? 'bg-danger/15 text-danger' : 'bg-ink-muted/15 text-ink';
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true">{paid ? '✓ ' : bad ? '⚠ ' : ''}</span>
      {INVOICE_STATUS_LABELS[status]}
    </span>
  );
}

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
    </div>
  );
}
