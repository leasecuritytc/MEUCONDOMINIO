'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { NoticeDetail } from '@s3c/contracts';
import { Alert, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { CategoryChip, PriorityBadge, formatDateTime } from './badges';
import { Markdown } from './markdown';

/** Aviso aberto: texto, histórico de edições e, quando exigido, botão de ciência fixo embaixo. */
export function NoticeView({ notice }: { notice: NoticeDetail }) {
  const router = useRouter();
  const [ackAt, setAckAt] = useState(notice.acknowledgedAt);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsAck = notice.pendingAck && !ackAt;

  async function ack() {
    setBusy(true);
    const r = await bff<{ acknowledgedAt: string }>('POST', `notices/${notice.id}/ack`, {});
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setAckAt(r.data.acknowledgedAt);
    router.refresh();
  }

  return (
    <article className={needsAck ? 'pb-28' : undefined}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <PriorityBadge priority={notice.priority} />
        <CategoryChip category={notice.category} />
        {notice.pinned && (
          <span className="text-xs font-medium text-ink-muted">
            <span aria-hidden="true">📌 </span>Fixado
          </span>
        )}
      </div>
      <h1 className="text-2xl font-semibold">{notice.title}</h1>
      <p className="mt-1 text-sm text-ink-muted">
        {notice.authorName ? `${notice.authorName} · ` : ''}
        {formatDateTime(notice.publishedAt)}
        {notice.edited && ` · editado (versão ${notice.version})`}
      </p>
      <div className="mt-5">
        <Markdown source={notice.bodyMarkdown} />
      </div>

      {notice.versions.length > 0 && (
        <details className="mt-8 rounded-xl border border-ink-muted/20 p-4">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-medium">Ver versões anteriores ({notice.versions.length})</summary>
          <ol className="mt-3 space-y-4">
            {notice.versions.map((v) => (
              <li key={v.version} className="border-t border-ink-muted/15 pt-3">
                <p className="text-xs text-ink-muted">
                  Versão {v.version} · substituída em {formatDateTime(v.editedAt)}
                </p>
                <p className="font-semibold">{v.title}</p>
                <Markdown source={v.bodyMarkdown} />
              </li>
            ))}
          </ol>
        </details>
      )}

      {ackAt && (
        <p role="status" className="mt-6 rounded-lg bg-success/10 p-3 text-sm font-medium text-success">
          <span aria-hidden="true">✓ </span>Ciência registrada em {formatDateTime(ackAt)}
        </p>
      )}
      {error && (
        <div className="mt-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}
      {needsAck && (
        <div className="fixed inset-x-0 bottom-0 border-t border-ink-muted/20 bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-3xl">
            <button type="button" onClick={ack} disabled={busy} className={`${buttonPrimary} w-full`}>
              {busy ? 'Registrando…' : 'Li e estou ciente'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
