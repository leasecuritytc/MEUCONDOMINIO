import Link from 'next/link';
import { TICKET_TYPE_LABELS, type TicketListItem, type TicketManageListItem } from '@s3c/contracts';
import { PriorityText, SlaBadge, StatusBadge, formatDateTime } from './badges';

/** Lista de chamados (do autor ou da gestão). */
export function TicketList({ items, empty, management = false }: { items: (TicketListItem | TicketManageListItem)[]; empty: string; management?: boolean }) {
  if (items.length === 0) return <p className="rounded-xl border border-dashed border-ink-muted/30 p-8 text-center text-ink-muted">{empty}</p>;
  return (
    <ul className="space-y-3">
      {items.map((t) => {
        const m = t as TicketManageListItem;
        return (
          <li key={t.id}>
            <Link href={`/chamados/${t.id}`} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-ink-muted">#{t.protocol}</span>
                <StatusBadge status={t.status} />
                {management && <SlaBadge state={t.slaState} />}
                <span className="rounded-full border border-ink-muted/30 px-2.5 py-0.5 text-xs text-ink-muted">{TICKET_TYPE_LABELS[t.type]}</span>
              </div>
              <h3 className="font-semibold">{t.title}</h3>
              <p className="mt-1 text-xs text-ink-muted">
                {t.category} · {formatDateTime(t.createdAt)}
                {management && m.respondentUnitLabel ? ` · contra ${m.respondentUnitLabel}` : ''}
                {management && m.assignedName ? ` · ${m.assignedName}` : ''}
              </p>
              {management && (
                <p className="mt-1">
                  <PriorityText priority={t.priority} />
                </p>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
