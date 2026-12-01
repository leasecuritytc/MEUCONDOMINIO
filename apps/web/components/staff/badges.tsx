import { DOCUMENT_ALERT_DAYS, STAFF_ACCESS_LABELS, type DocumentState, type StaffAccessState } from '@s3c/contracts';

const ACCESS_STYLE: Record<StaffAccessState, string> = {
  active: 'border-success/40 text-success',
  scheduled: 'border-primary/40 text-primary',
  expired: 'border-warning/50 text-warning',
  suspended: 'border-danger/40 text-danger',
  ended: 'border-ink-muted/30 text-ink-muted',
};

/** Situação do acesso: sempre com texto, nunca só cor (WCAG 1.4.1). */
export function AccessBadge({ state }: { state: StaffAccessState }) {
  return <span className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${ACCESS_STYLE[state]}`}>{STAFF_ACCESS_LABELS[state]}</span>;
}

export const formatDate = (iso: string) => iso.split('-').reverse().join('/');

export function DocumentBadge({ state, expiresAt }: { state: DocumentState; expiresAt: string | null }) {
  if (state === 'no_expiry' || !expiresAt) return <span className="text-xs text-ink-muted">Sem validade</span>;
  const text = state === 'expired' ? `Vencido em ${formatDate(expiresAt)}` : state === 'expiring' ? `Vence em ${formatDate(expiresAt)}` : `Válido até ${formatDate(expiresAt)}`;
  const style = state === 'expired' ? 'border-danger/40 text-danger' : state === 'expiring' ? 'border-warning/50 text-warning' : 'border-ink-muted/30 text-ink-muted';
  return (
    <span className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${style}`} title={state === 'expiring' ? `Vence nos próximos ${DOCUMENT_ALERT_DAYS} dias` : undefined}>
      {text}
    </span>
  );
}
