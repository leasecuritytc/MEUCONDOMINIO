'use client';

import { useRef, useState } from 'react';
import {
  formatBytes,
  MEDIA_ACCEPT,
  MEDIA_AREA_LABELS,
  MEDIA_AREAS,
  MEDIA_KIND_LABELS,
  MEDIA_LIMITS,
  mediaMetaSchema,
  type MediaArea,
  type MediaItemView,
  type MediaListResponse,
  type MediaUsage,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { buttonPrimary, buttonSecondary, Field, SelectField } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

type State = { items: MediaItemView[]; usage: MediaUsage | null };
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm'];

/** Envio com barra de progresso (XHR), conferência prévia de tipo e tamanho, edição, capa, ordem e arquivamento. */
export function MediaManager({ initial }: { initial: { items: MediaItemView[]; usage: MediaUsage | null } }) {
  const [state, setState] = useState<State>(initial);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'erro'; text: string } | null>(null);
  const [editing, setEditing] = useState<MediaItemView | null>(null);
  const [archiving, setArchiving] = useState<MediaItemView | null>(null);

  async function reload() {
    const r = await bff<MediaListResponse>('GET', 'media');
    if (r.ok) setState(r.data);
  }

  async function patch(item: MediaItemView, body: Record<string, unknown>, ok: string) {
    const r = await bff<MediaItemView>('PATCH', `media/${item.id}`, body);
    setMsg(r.ok ? { kind: 'ok', text: ok } : { kind: 'erro', text: r.error.message });
    if (r.ok) await reload();
  }

  const photos = state.items.filter((i) => i.kind === 'photo');
  const videos = state.items.filter((i) => i.kind === 'video');

  return (
    <div className="space-y-8">
      <div aria-live="polite">
        {msg && (
          <p
            role={msg.kind === 'erro' ? 'alert' : 'status'}
            className={`rounded-lg border p-3 text-sm ${msg.kind === 'erro' ? 'border-danger/30 bg-danger/10 text-danger' : 'border-success/30 bg-success/10 text-success'}`}
          >
            {msg.text}
          </p>
        )}
      </div>

      {state.usage && <UsageMeter usage={state.usage} />}

      <Uploader
        onDone={async (title) => {
          setMsg({ kind: 'ok', text: `“${title}” enviado.` });
          await reload();
        }}
        onError={(text) => setMsg({ kind: 'erro', text })}
      />

      <section aria-labelledby="fotos-cadastradas">
        <h2 id="fotos-cadastradas" className="mb-3 text-lg font-semibold">
          Fotos ({photos.length})
        </h2>
        {photos.length === 0 ? (
          <EmptyState art="fotos" title="Nenhuma foto cadastrada">
            Enquanto isso, o condomínio vê as imagens ilustrativas da SECURITY3C, marcadas como ilustração.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((p, i) => (
              <li key={p.id} className="overflow-hidden rounded-xl border border-ink-muted/20 bg-surface">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.altText} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  {p.isCover && <span className="absolute left-2 top-2 rounded-full bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink">★ Capa</span>}
                </div>
                <ItemBody item={p} />
                <div className="flex flex-wrap gap-2 border-t border-ink-muted/15 p-3">
                  {!p.isCover && (
                    <button type="button" className={buttonSecondary} onClick={() => patch(p, { isCover: true }, `“${p.title}” agora é a capa.`)}>
                      Usar como capa
                    </button>
                  )}
                  <button
                    type="button"
                    className={buttonSecondary}
                    disabled={i === 0}
                    aria-label={`Mover “${p.title}” para antes`}
                    onClick={() => patch(p, { position: Math.max(0, photos[i - 1]!.position - 1) }, 'Ordem atualizada.')}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className={buttonSecondary}
                    disabled={i === photos.length - 1}
                    aria-label={`Mover “${p.title}” para depois`}
                    onClick={() => patch(p, { position: Math.min(999, photos[i + 1]!.position + 1) }, 'Ordem atualizada.')}
                  >
                    →
                  </button>
                  <button type="button" className={buttonSecondary} onClick={() => setEditing(p)}>
                    Editar
                  </button>
                  <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => setArchiving(p)}>
                    Arquivar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="videos-cadastrados">
        <h2 id="videos-cadastrados" className="mb-3 text-lg font-semibold">
          Vídeos ({videos.length})
        </h2>
        {videos.length === 0 ? (
          <EmptyState art="fotos" title="Nenhum vídeo cadastrado">
            A página do condomínio mostra o vídeo ilustrativo da SECURITY3C até haver um vídeo real.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {videos.map((v) => (
              <li key={v.id} className="overflow-hidden rounded-xl border border-ink-muted/20 bg-surface">
                <video controls preload="metadata" playsInline className="aspect-video w-full bg-black" aria-label={v.title}>
                  <source src={v.url} type={v.mime} />
                </video>
                <ItemBody item={v} />
                <div className="flex flex-wrap gap-2 border-t border-ink-muted/15 p-3">
                  <button type="button" className={buttonSecondary} onClick={() => setEditing(v)}>
                    Editar
                  </button>
                  <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => setArchiving(v)}>
                    Arquivar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <EditDialog
        item={editing}
        onClose={() => setEditing(null)}
        onSave={async (item, body) => {
          setEditing(null);
          await patch(item, body, 'Alterações salvas.');
        }}
      />
      <ArchiveDialog
        item={archiving}
        onClose={() => setArchiving(null)}
        onDone={async (title) => {
          setArchiving(null);
          setMsg({ kind: 'ok', text: `“${title}” arquivado. O arquivo fica guardado e sai da página do condomínio.` });
          await reload();
        }}
      />
    </div>
  );
}

function ItemBody({ item }: { item: MediaItemView }) {
  return (
    <div className="space-y-1 p-3">
      <p className="font-semibold">{item.title}</p>
      <p className="text-sm text-ink-muted">
        {MEDIA_KIND_LABELS[item.kind]} · {MEDIA_AREA_LABELS[item.area]} · {formatBytes(item.sizeBytes)}
      </p>
      <p className="text-sm">
        <span className="font-medium">Descrição: </span>
        {item.altText}
      </p>
    </div>
  );
}

function UsageMeter({ usage }: { usage: MediaUsage }) {
  const pct = Math.min(100, Math.round((usage.bytes / usage.quotaBytes) * 100));
  return (
    <section aria-labelledby="espaco" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 id="espaco" className="text-sm font-semibold">
        Espaço usado
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        {formatBytes(usage.bytes)} de {formatBytes(usage.quotaBytes)} ({pct}%) · {usage.photos} de {usage.maxPhotos} fotos · {usage.videos} de {usage.maxVideos}{' '}
        vídeos
      </p>
      <div
        role="progressbar"
        aria-labelledby="espaco"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-muted"
      >
        <div className={`h-full ${pct >= 90 ? 'bg-danger' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
      </div>
    </section>
  );
}

function Uploader({ onDone, onError }: { onDone: (title: string) => void; onError: (msg: string) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<number | null>(null);

  function pick(f: File | null) {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setFile(null);
    setErrors({});
    if (!f) return;
    const isPhoto = PHOTO_TYPES.includes(f.type);
    const isVideo = VIDEO_TYPES.includes(f.type);
    if (!isPhoto && !isVideo) return setErrors({ file: 'Use foto JPG, PNG ou WebP, ou vídeo MP4 ou WebM.' });
    const max = isPhoto ? MEDIA_LIMITS.photoMaxBytes : MEDIA_LIMITS.videoMaxBytes;
    if (f.size > max) return setErrors({ file: `${isPhoto ? 'Foto' : 'Vídeo'} acima de ${formatBytes(max)} (este tem ${formatBytes(f.size)}).` });
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return setErrors({ file: 'Escolha um arquivo' });
    const fd = new FormData(e.currentTarget);
    const parsed = mediaMetaSchema.safeParse({ title: fd.get('title'), altText: fd.get('altText'), area: fd.get('area'), isCover: fd.get('isCover') === 'on' });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      return setErrors(errs);
    }
    if (parsed.data.isCover && !PHOTO_TYPES.includes(file.type)) return setErrors({ isCover: 'A capa precisa ser uma foto' });
    setErrors({});
    setProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/midia');
    xhr.setRequestHeader('x-media-meta', encodeURIComponent(JSON.stringify(parsed.data)));
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        form.current?.reset();
        pick(null);
        onDone(parsed.data.title);
        return;
      }
      if (xhr.status === 401) {
        window.location.href = `/login?erro=sessao&returnTo=${encodeURIComponent(window.location.pathname)}`;
        return;
      }
      let message = 'Não foi possível enviar. Tente de novo.';
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; fields?: Record<string, string> };
        if (body.fields) setErrors(body.fields);
        if (body.message) message = body.message;
      } catch {
        if (xhr.status === 413) message = 'Arquivo grande demais para o servidor.';
      }
      onError(message);
    };
    xhr.onerror = () => {
      setProgress(null);
      onError('A conexão caiu durante o envio. Tente de novo.');
    };
    xhr.send(file);
  }

  const busy = progress !== null;
  return (
    <section aria-labelledby="enviar" className="rounded-xl border border-ink-muted/20 bg-surface p-4 sm:p-6">
      <h2 id="enviar" className="text-lg font-semibold">
        Enviar foto ou vídeo
      </h2>
      <p className="mb-4 text-sm text-ink-muted">
        Foto JPG, PNG ou WebP até {formatBytes(MEDIA_LIMITS.photoMaxBytes)}; vídeo MP4 ou WebM até {formatBytes(MEDIA_LIMITS.videoMaxBytes)}. Use só imagens que
        o condomínio autorizou, sem rostos de moradores ou placas de carro legíveis.
      </p>
      <form ref={form} onSubmit={submit} noValidate className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field
            label="Arquivo"
            name="file"
            type="file"
            accept={MEDIA_ACCEPT}
            error={errors.file}
            disabled={busy}
            onChange={(e) => pick(e.currentTarget.files?.[0] ?? null)}
            className="[&_input]:h-auto [&_input]:py-3"
          />
        </div>
        {preview && file && (
          <div className="md:col-span-2">
            {PHOTO_TYPES.includes(file.type) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Prévia do arquivo escolhido" className="max-h-64 rounded-lg object-contain" />
            ) : (
              <video src={preview} controls preload="metadata" className="max-h-64 rounded-lg" aria-label="Prévia do vídeo escolhido" />
            )}
            <p className="mt-1 text-sm text-ink-muted">
              {file.name} · {formatBytes(file.size)}
            </p>
          </div>
        )}
        <Field label="Título" name="title" maxLength={80} required error={errors.title} disabled={busy} placeholder="Ex.: Piscina adulta" />
        <SelectField label="Área" name="area" defaultValue="" error={errors.area} disabled={busy} required>
          <option value="" disabled>
            Escolha
          </option>
          {MEDIA_AREAS.map((a) => (
            <option key={a} value={a}>
              {MEDIA_AREA_LABELS[a as MediaArea]}
            </option>
          ))}
        </SelectField>
        <div className="md:col-span-2">
          <Field
            label="Descrição da imagem (texto alternativo)"
            name="altText"
            maxLength={250}
            required
            error={errors.altText}
            disabled={busy}
            hint="Diga o que aparece, para quem usa leitor de tela. Ex.: Piscina com deck de madeira e guarda-sóis verdes."
          />
        </div>
        <label className="flex min-h-[44px] items-center gap-3 md:col-span-2">
          <input
            type="checkbox"
            name="isCover"
            disabled={busy}
            className="h-5 w-5 accent-[rgb(var(--c-primary))]"
            aria-describedby={errors.isCover ? 'capa-erro' : undefined}
          />
          <span className="text-sm">Usar como capa (aparece no início e no topo da página do condomínio)</span>
        </label>
        {errors.isCover && (
          <p id="capa-erro" className="-mt-3 text-sm text-danger md:col-span-2">
            {errors.isCover}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-4 md:col-span-2">
          <button type="submit" className={buttonPrimary} disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar'}
          </button>
          {busy && (
            <div className="min-w-[200px] flex-1">
              <div
                role="progressbar"
                aria-label="Envio do arquivo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="h-2 overflow-hidden rounded-full bg-surface-muted"
              >
                <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-1 text-sm text-ink-muted">{progress}% enviado</p>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}

function EditDialog({
  item,
  onClose,
  onSave,
}: {
  item: MediaItemView | null;
  onClose: () => void;
  onSave: (item: MediaItemView, body: Record<string, unknown>) => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <Dialog open={Boolean(item)} title={item ? `Editar “${item.title}”` : 'Editar'} onClose={onClose}>
      {item && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const r = mediaMetaSchema.safeParse({ title: fd.get('title'), altText: fd.get('altText'), area: fd.get('area') });
            if (!r.success) {
              const errs: Record<string, string> = {};
              for (const i of r.error.issues) errs[String(i.path[0])] ??= i.message;
              return setErrors(errs);
            }
            setErrors({});
            onSave(item, { title: r.data.title, altText: r.data.altText, area: r.data.area });
          }}
        >
          <Field label="Título" name="title" defaultValue={item.title} maxLength={80} error={errors.title} />
          <SelectField label="Área" name="area" defaultValue={item.area} error={errors.area}>
            {MEDIA_AREAS.map((a) => (
              <option key={a} value={a}>
                {MEDIA_AREA_LABELS[a as MediaArea]}
              </option>
            ))}
          </SelectField>
          <Field label="Descrição (texto alternativo)" name="altText" defaultValue={item.altText} maxLength={250} error={errors.altText} />
          <div className="flex justify-end gap-2">
            <button type="button" className={buttonSecondary} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={buttonPrimary}>
              Salvar
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function ArchiveDialog({ item, onClose, onDone }: { item: MediaItemView | null; onClose: () => void; onDone: (title: string) => void }) {
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={Boolean(item)} title={item ? `Arquivar “${item.title}”` : 'Arquivar'} onClose={onClose}>
      {item && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
            if (reason.length < 5) return setError('Informe o motivo');
            setBusy(true);
            const r = await bff('POST', `media/${item.id}/archive`, { reason });
            setBusy(false);
            if (!r.ok) return setError(r.error.message);
            setError(undefined);
            onDone(item.title);
          }}
        >
          <p className="text-sm text-ink-muted">
            O item sai da página do condomínio. Nada é apagado: o arquivo e o registro ficam guardados, com data e motivo.
          </p>
          <Field label="Motivo" name="reason" maxLength={200} error={error} placeholder="Ex.: foto desatualizada após a reforma" />
          <div className="flex justify-end gap-2">
            <button type="button" className={buttonSecondary} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={`${buttonPrimary} bg-danger hover:bg-danger/90`} disabled={busy}>
              Arquivar
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
