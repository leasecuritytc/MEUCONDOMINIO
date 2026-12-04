'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { archiveNoticeSchema, type NoticeManageItem } from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';
import { CategoryChip, PriorityBadge, StatusBadge, formatDateTime } from './badges';
import { EmptyState } from '@/components/ui/empty-state';

/** Lista da gestão: situação, alcance (leram/ciente) e ações por aviso. */
export function ManageList({ items, notice }: { items: NoticeManageItem[]; notice: string | null }) {
  const router = useRouter();
  const [target, setTarget] = useState<NoticeManageItem | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onArchive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!target) return;
    const v = validate(archiveNoticeSchema, { reason: new FormData(e.currentTarget).get('reason') });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    const r = await bff('POST', `notices/${target.id}/archive`, v.data);
    setBusy(false);
    if (!r.ok) return setBanner(r.error.message);
    setTarget(null);
    router.refresh();
  }

  async function unschedule(id: string) {
    const r = await bff('POST', `notices/${id}/unschedule`, {});
    if (!r.ok) return setBanner(r.error.message);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {notice && <Alert kind="success">{notice}</Alert>}
      {banner && !target && <Alert kind="error">{banner}</Alert>}
      <div className="flex justify-end">
        <Link href="/gestao/avisos/novo" className={buttonPrimary}>
          Novo aviso
        </Link>
      </div>
      {items.length === 0 ? (
        <EmptyState art="avisos" title="Nenhum aviso ainda">Crie o primeiro comunicado para os moradores.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {items.map((n) => {
            const pct = n.recipients ? Math.round(((n.requiresAck ? n.acknowledged : n.opened) / n.recipients) * 100) : 0;
            const done = n.requiresAck ? n.acknowledged : n.opened;
            return (
              <li key={n.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={n.status} />
                  <PriorityBadge priority={n.priority} />
                  <CategoryChip category={n.category} />
                  {n.pinned && <span className="text-xs text-ink-muted">📌 Fixado</span>}
                </div>
                <h3 className="font-semibold">{n.title}</h3>
                <p className="text-xs text-ink-muted">
                  {n.status === 'scheduled' ? `Agendado para ${formatDateTime(n.scheduledAt)}` : n.publishedAt ? `Publicado em ${formatDateTime(n.publishedAt)}` : `Atualizado em ${formatDateTime(n.updatedAt)}`}
                </p>
                {n.status === 'published' && (
                  <div className="mt-3">
                    <div role="progressbar" aria-valuemin={0} aria-valuemax={n.recipients} aria-valuenow={done} aria-label={n.requiresAck ? 'Ciência' : 'Leitura'} className="h-2 w-full overflow-hidden rounded-full bg-ink-muted/15">
                      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 text-sm">
                      {done} de {n.recipients} {n.requiresAck ? (done === 1 ? 'deu ciência' : 'deram ciência') : done === 1 ? 'leu' : 'leram'}
                    </p>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {n.status !== 'archived' && (
                    <Link href={`/gestao/avisos/${n.id}`} className={buttonSecondary}>
                      {n.status === 'published' ? 'Editar texto' : 'Abrir'}
                    </Link>
                  )}
                  {n.status === 'published' && (
                    <Link href={`/gestao/avisos/${n.id}/relatorio`} className={buttonSecondary}>
                      Relatório
                    </Link>
                  )}
                  {n.status === 'scheduled' && (
                    <button type="button" className={buttonSecondary} onClick={() => unschedule(n.id)}>
                      Cancelar agendamento
                    </button>
                  )}
                  {n.status !== 'archived' && (
                    <button type="button" className={buttonSecondary} onClick={() => (setErrors({}), setBanner(null), setTarget(n))}>
                      Arquivar
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={target !== null} title="Arquivar aviso" onClose={() => setTarget(null)}>
        <form onSubmit={onArchive} noValidate className="space-y-4">
          <p className="text-sm">“{target?.title}” sai do mural. O registro e o relatório continuam guardados.</p>
          {banner && <Alert kind="error">{banner}</Alert>}
          <Field name="reason" label="Motivo" error={errors.reason} />
          <div className="flex justify-end gap-3">
            <button type="button" className={buttonSecondary} onClick={() => setTarget(null)}>
              Voltar
            </button>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              Arquivar
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
