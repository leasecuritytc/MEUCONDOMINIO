'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  DELIVERY_CHANNELS,
  DELIVERY_CHANNEL_LABELS,
  type DeliveryChannel,
  NOTICE_CATEGORIES,
  NOTICE_CATEGORY_LABELS,
  NOTICE_PRIORITIES,
  NOTICE_PRIORITY_LABELS,
  URGENT_CONFIRMATION,
  checkExpiry,
  checkSchedule,
  noticeInputSchema,
  type AudiencePreview,
  type NoticeCategory,
  type NoticeManageDetail,
  type NoticePriority,
  type StructureNode,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';
import { AudienceBuilder, emptyAudience, fromAudience, toAudience, type AudienceState } from './audience-builder';
import { Markdown } from './markdown';

const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

/** Editor de aviso: conteúdo com prévia, público com contagem ao vivo, opções e publicação. */
export function NoticeForm({ notice, structures, structureLabel }: { notice?: NoticeManageDetail; structures: StructureNode[]; structureLabel: string }) {
  const router = useRouter();
  const published = notice?.status === 'published';
  const [title, setTitle] = useState(notice?.title ?? '');
  const [body, setBody] = useState(notice?.bodyMarkdown ?? '');
  const [category, setCategory] = useState<NoticeCategory>(notice?.category ?? 'general');
  const [priority, setPriority] = useState<NoticePriority>(notice?.priority ?? 'normal');
  const [audience, setAudience] = useState<AudienceState>(notice ? fromAudience(notice.audience) : emptyAudience);
  const [extra, setExtra] = useState<DeliveryChannel[]>(() => (notice?.channels ?? []).filter((c): c is DeliveryChannel => (DELIVERY_CHANNELS as readonly string[]).includes(c)));
  const [requiresAck, setRequiresAck] = useState(notice?.requiresAck ?? false);
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [expires, setExpires] = useState(toLocalInput(notice?.expiresAt));
  const [when, setWhen] = useState(toLocalInput(notice?.scheduledAt));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState('');

  const aud = toAudience(audience);
  const audKey = JSON.stringify(aud);
  // Contagem ao vivo do público (debounce de 500 ms).
  useEffect(() => {
    if (published || aud.length === 0) return setPreview(null);
    const t = setTimeout(async () => {
      const r = await bff<AudiencePreview>('POST', 'notices/preview-audience', { audience: aud });
      setPreview(r.ok ? r.data : null);
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audKey, published]);

  function collect() {
    const v = validate(noticeInputSchema, {
      title,
      bodyMarkdown: body,
      category,
      priority,
      audience: aud,
      channels: ['in_app', ...extra],
      requiresAck,
      pinned,
      expiresAt: toIso(expires),
    });
    if (!v.ok) {
      setErrors(v.errors);
      return null;
    }
    const exp = checkExpiry(v.data.expiresAt ? new Date(v.data.expiresAt) : null, null);
    if (exp) {
      setErrors({ expiresAt: exp });
      return null;
    }
    setErrors({});
    return v.data;
  }

  /** Cria ou atualiza o rascunho e devolve o id. */
  async function save(): Promise<string | null> {
    const data = collect();
    if (!data) return null;
    setBusy(true);
    setBanner(null);
    const patch = published ? { title: data.title, bodyMarkdown: data.bodyMarkdown, category: data.category, pinned: data.pinned, expiresAt: data.expiresAt ?? null } : data;
    const r = notice ? await bff('PATCH', `notices/${notice.id}`, patch) : await bff<{ id: string }>('POST', 'notices', data);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      setBanner(r.error.message);
      return null;
    }
    return notice ? notice.id : (r.data as { id: string }).id;
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    const id = await save();
    if (!id) return;
    if (!notice) return router.push(`/gestao/avisos/${id}?criado=1`);
    setInfo(published ? 'Alterações salvas. O texto anterior ficou no histórico.' : 'Rascunho salvo.');
    router.refresh();
  }

  /** O rascunho já foi criado: segue para a edição dele, para não duplicar em nova tentativa. */
  function failAfterSave(id: string, message: string) {
    if (notice) return setBanner(message);
    router.replace(`/gestao/avisos/${id}?erro=${encodeURIComponent(message)}`);
  }

  async function onSchedule() {
    const bad = when ? checkSchedule(new Date(when)) : 'Escolha a data e a hora';
    if (bad) return setErrors({ scheduledAt: bad });
    const id = await save();
    if (!id) return;
    setBusy(true);
    const r = await bff('POST', `notices/${id}/schedule`, { scheduledAt: toIso(when) });
    setBusy(false);
    if (!r.ok) return failAfterSave(id, r.error.message);
    router.push('/gestao/avisos?agendado=1');
  }

  async function onPublish() {
    const id = await save();
    if (!id) return setConfirm(false);
    setBusy(true);
    const r = await bff<{ recipients: number }>('POST', `notices/${id}/publish`, priority === 'urgent' ? { confirmUrgent: typed } : {});
    setBusy(false);
    if (!r.ok) {
      setConfirm(false);
      return failAfterSave(id, r.error.message);
    }
    router.push(`/gestao/avisos/${id}/relatorio?publicado=1`);
  }

  const urgentOk = priority !== 'urgent' || typed.trim().toUpperCase() === URGENT_CONFIRMATION;

  return (
    <form onSubmit={onSave} noValidate className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-6">
        {banner && <Alert kind="error">{banner}</Alert>}
        {info && <Alert kind="success">{info}</Alert>}
        {published && <Alert kind="info">Aviso publicado: dá para ajustar texto, categoria, fixação e expiração. Cada mudança no texto guarda a versão anterior. Para outro público, publique um novo aviso.</Alert>}

        <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <legend className="px-1 font-semibold">Conteúdo</legend>
          <Field name="title" label="Título" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} maxLength={120} />
          <SelectField name="category" label="Categoria" value={category} onChange={(e) => setCategory(e.target.value as NoticeCategory)} error={errors.category}>
            {NOTICE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {NOTICE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </SelectField>
          <div>
            <label htmlFor="body" className="mb-1 block text-sm font-medium">
              Texto
            </label>
            <textarea
              id="body"
              name="body"
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-invalid={Boolean(errors.bodyMarkdown)}
              aria-describedby="body-dica body-erro"
              className={`${inputClass} h-auto py-3 ${errors.bodyMarkdown ? 'border-danger' : 'border-ink-muted/30'}`}
            />
            <p id="body-dica" className="mt-1 flex justify-between text-xs text-ink-muted">
              <span>Aceita **negrito**, *itálico*, listas com “- ”, títulos com “# ” e links https://. Sem HTML.</span>
              <span>{body.length}/10.000</span>
            </p>
            {errors.bodyMarkdown && (
              <p id="body-erro" role="alert" className="text-sm text-danger">
                {errors.bodyMarkdown}
              </p>
            )}
          </div>
        </fieldset>

        {!published && <AudienceBuilder value={audience} onChange={setAudience} structures={structures} structureLabel={structureLabel} error={errors.audience} />}

        <fieldset className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <legend className="px-1 font-semibold">Opções</legend>
          {!published && (
            <div role="radiogroup" aria-label="Prioridade" className="flex flex-wrap gap-2">
              {NOTICE_PRIORITIES.map((p) => (
                <label
                  key={p}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-accent ${
                    priority === p ? 'border-primary bg-primary/10' : 'border-ink-muted/30'
                  }`}
                >
                  <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} className="accent-primary" />
                  {p === 'urgent' && <span aria-hidden="true">⚠</span>}
                  {NOTICE_PRIORITY_LABELS[p]}
                </label>
              ))}
            </div>
          )}
          {!published && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Além do mural, avisar por</legend>
              {DELIVERY_CHANNELS.map((c) => (
                <Checkbox key={c} label={DELIVERY_CHANNEL_LABELS[c]} checked={extra.includes(c)} onChange={(e) => setExtra(e.target.checked ? [...extra, c] : extra.filter((x) => x !== c))} />
              ))}
              <p className="text-xs text-ink-muted">Só recebe quem tem o contato cadastrado e não recusou o canal. SMS e WhatsApp exigem a autorização da pessoa (em aviso urgente, vale se ela não tiver recusado) e o canal contratado.</p>
            </fieldset>
          )}
          {!published && <Checkbox label="Exigir ciência (“Li e estou ciente”)" checked={requiresAck} onChange={(e) => setRequiresAck(e.target.checked)} />}
          <Checkbox label="Fixar no topo do mural (no máximo 3)" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          <Field type="datetime-local" name="expires" label="Sai do mural em (opcional)" value={expires} onChange={(e) => setExpires(e.target.value)} error={errors.expiresAt} />
          {!published && <Field type="datetime-local" name="when" label="Agendar para" hint="Para publicar depois, escolha data e hora e use “Agendar”." value={when} onChange={(e) => setWhen(e.target.value)} error={errors.scheduledAt} />}
        </fieldset>

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={published ? buttonPrimary : buttonSecondary}>
            {published ? 'Salvar alterações' : 'Salvar rascunho'}
          </button>
          {!published && (
            <>
              <button type="button" disabled={busy} onClick={onSchedule} className={buttonSecondary}>
                Agendar
              </button>
              <button
                type="button"
                disabled={busy}
                className={buttonPrimary}
                onClick={() => {
                  if (collect()) (setTyped(''), setConfirm(true));
                }}
              >
                Publicar agora
              </button>
            </>
          )}
        </div>
      </div>

      <aside aria-label="Prévia" className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {!published && (
          <div className="rounded-xl border border-ink-muted/20 bg-surface p-4 text-sm" aria-live="polite">
            <p className="font-semibold">Público</p>
            {preview ? (
              <p className="mt-1">
                Será enviado para <strong>{preview.people}</strong> {preview.people === 1 ? 'pessoa' : 'pessoas'} em <strong>{preview.units}</strong>{' '}
                {preview.units === 1 ? 'unidade' : 'unidades'}.
                {preview.withoutLogin > 0 && <span className="block text-ink-muted">{preview.withoutLogin} ainda sem acesso ao app (não verão no mural).</span>}
              </p>
            ) : (
              <p className="mt-1 text-ink-muted">Escolha o público para ver a contagem.</p>
            )}
          </div>
        )}
        <div className="rounded-xl border border-ink-muted/20 bg-surface p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Como o morador vê</p>
          <p className="font-semibold">{title || 'Título do aviso'}</p>
          <div className="mt-2 text-sm">{body ? <Markdown source={body} /> : <span className="text-ink-muted">O texto aparece aqui.</span>}</div>
        </div>
      </aside>

      <Dialog open={confirm} title="Publicar agora?" onClose={() => setConfirm(false)}>
        <div className="space-y-4">
          <p className="text-sm">
            O aviso “{title}” será publicado para{' '}
            <strong>{preview ? `${preview.people} ${preview.people === 1 ? 'pessoa' : 'pessoas'} (${preview.units} ${preview.units === 1 ? 'unidade' : 'unidades'})` : 'o público escolhido'}</strong> pelo mural
            {requiresAck ? ', com pedido de ciência' : ''}. O público fica congelado a partir de agora.
          </p>
          {priority === 'urgent' && (
            <Field label={`Aviso urgente: digite ${URGENT_CONFIRMATION} para confirmar`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          )}
          <div className="flex justify-end gap-3">
            <button type="button" className={buttonSecondary} onClick={() => setConfirm(false)}>
              Voltar
            </button>
            <button type="button" className={buttonPrimary} disabled={busy || !urgentOk} onClick={onPublish}>
              {busy ? 'Publicando…' : 'Publicar'}
            </button>
          </div>
        </div>
      </Dialog>
    </form>
  );
}
