'use client';

import Link from 'next/link';
import { useState } from 'react';
import { NOTICE_CATEGORIES, NOTICE_CATEGORY_LABELS, type NoticeCard, type NoticeCategory } from '@s3c/contracts';
import { CategoryChip, PriorityBadge, formatDateTime } from './badges';
import { EmptyState } from '@/components/ui/empty-state';

/** Mural do morador: fixados no topo, filtro por categoria e marcação de não lido. */
export function Mural({ notices }: { notices: NoticeCard[] }) {
  const [cat, setCat] = useState<NoticeCategory | null>(null);
  const shown = cat ? notices.filter((n) => n.category === cat) : notices;
  const used = NOTICE_CATEGORIES.filter((c) => notices.some((n) => n.category === c));

  return (
    <section aria-labelledby="mural-titulo">
      <h2 id="mural-titulo" className="sr-only">
        Avisos
      </h2>
      {used.length > 1 && (
        <div role="group" aria-label="Filtrar por categoria" className="mb-4 flex flex-wrap gap-2">
          <Chip pressed={cat === null} onClick={() => setCat(null)}>
            Todos
          </Chip>
          {used.map((c) => (
            <Chip key={c} pressed={cat === c} onClick={() => setCat(cat === c ? null : c)}>
              {NOTICE_CATEGORY_LABELS[c]}
            </Chip>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState art="avisos" title="Nenhum aviso por aqui">Quando a administração publicar um comunicado, ele aparece neste mural.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-live="polite">
          {shown.map((n) => (
            <li key={n.id}>
              <Link
                href={`/avisos/${n.id}`}
                className={`block rounded-xl border bg-surface p-4 transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  n.priority === 'urgent' ? 'border-danger/60' : 'border-ink-muted/20'
                }`}
              >
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  {n.unread && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-primary">
                      <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-primary" />
                      <span className="sr-only">Não lido</span>
                      <span aria-hidden="true">Novo</span>
                    </span>
                  )}
                  {n.pinned && (
                    <span className="text-xs font-medium text-ink-muted">
                      <span aria-hidden="true">📌 </span>Fixado
                    </span>
                  )}
                  <PriorityBadge priority={n.priority} />
                  <CategoryChip category={n.category} />
                  {n.pendingAck && <span className="rounded-full bg-warning/20 px-2.5 py-0.5 text-xs font-semibold">Aguardando sua ciência</span>}
                </div>
                <h3 className={`text-base ${n.unread ? 'font-bold' : 'font-semibold'}`}>{n.title}</h3>
                <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{n.excerpt}</p>
                <p className="mt-2 text-xs text-ink-muted">
                  {formatDateTime(n.publishedAt)}
                  {n.edited && ' · editado'}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-[44px] rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        pressed ? 'border-primary bg-primary text-white' : 'border-ink-muted/30 text-ink'
      }`}
    >
      {children}
    </button>
  );
}
