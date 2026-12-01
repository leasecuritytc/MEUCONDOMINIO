import { NOTICE_CATEGORY_LABELS, NOTICE_PRIORITY_LABELS, NOTICE_STATUS_LABELS, type NoticeCategory, type NoticePriority, type NoticeStatus } from '@s3c/contracts';

/** Prioridade nunca só por cor: ícone e texto vão junto (WCAG 1.4.1). */
export function PriorityBadge({ priority }: { priority: NoticePriority }) {
  if (priority === 'normal') return null;
  const urgent = priority === 'urgent';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${urgent ? 'bg-danger/15 text-danger' : 'bg-warning/20 text-ink'}`}>
      <span aria-hidden="true">{urgent ? '⚠' : '❗'}</span>
      {NOTICE_PRIORITY_LABELS[priority]}
    </span>
  );
}

export function CategoryChip({ category }: { category: NoticeCategory }) {
  return <span className="rounded-full border border-ink-muted/30 px-2.5 py-0.5 text-xs text-ink-muted">{NOTICE_CATEGORY_LABELS[category]}</span>;
}

export function StatusBadge({ status }: { status: NoticeStatus }) {
  const tone = status === 'published' ? 'bg-success/15 text-success' : status === 'scheduled' ? 'bg-accent/15 text-ink' : 'bg-ink-muted/15 text-ink-muted';
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{NOTICE_STATUS_LABELS[status]}</span>;
}

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const formatDateTime = (iso: string | null) => (iso ? fmt.format(new Date(iso)) : '—');
