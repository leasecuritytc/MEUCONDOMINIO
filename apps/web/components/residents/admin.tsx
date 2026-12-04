'use client';

import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import {
  REGISTRATION_STATUS_LABELS,
  RESIDENT_LINK_DEFAULT_DAYS,
  SIGNUP_RELATION_LABELS,
  VEHICLE_KIND_LABELS,
  createResidentLinkSchema,
  rejectRegistrationSchema,
  type CreatedResidentLink,
  type RegistrationListItem,
} from '@s3c/contracts';
import { CopyButton } from '@/components/finance/copy-button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const fmtPhone = (p: string) =>
  p.length === 11 ? `(${p.slice(0, 2)}) ${p.slice(2, 7)}-${p.slice(7)}` : p.length === 10 ? `(${p.slice(0, 2)}) ${p.slice(2, 6)}-${p.slice(6)}` : p;

/** QR do link, nas cores da SECURITY3C, com download em PNG para imprimir e colar na portaria ou no elevador. */
function LinkQr({ url, name }: { url: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    void QRCode.toDataURL(url, { width: 560, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0B2E1B', light: '#FFFFFF' } }).then(setSrc);
  }, [url]);
  if (!src) return null;
  return (
    <figure className="flex flex-col items-center gap-2 rounded-2xl border-4 border-gold bg-white p-4 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`QR code do link de cadastro: ${name}`} width={200} height={200} className="h-[200px] w-[200px]" />
      <figcaption className="text-sm font-semibold text-brand">Aponte a câmera e cadastre sua unidade</figcaption>
      <a href={src} download={`qr-cadastro-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`} className={buttonSecondary}>
        Baixar QR para imprimir
      </a>
    </figure>
  );
}

export function NewResidentLink({ groups }: { groups: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(CreatedResidentLink & { label: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(createResidentLinkSchema, {
      label: String(f.get('label') ?? ''),
      structureId: String(f.get('structureId') ?? '') || null,
      validDays: Number(f.get('validDays') || RESIDENT_LINK_DEFAULT_DAYS),
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<CreatedResidentLink>('POST', 'residents/links', v.data);
    setBusy(false);
    if (r.ok) {
      setResult({ ...r.data, label: v.data.label });
      router.refresh();
    } else setError(r.error.message);
  };

  const msg = result
    ? `Olá, vizinhos! Para manter a portaria atualizada, cadastre quem mora na sua unidade e os veículos neste link (leva 2 minutos, não pede CPF). Vale até ${fmt(result.expiresAt)}:\n${result.url}`
    : '';

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border-b-4 border-gold bg-brand p-5 text-brand-ink shadow-md sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">Cartão de cadastro</p>
          <p className="text-lg font-semibold">Gere o link e envie aos moradores</p>
          <p className="text-sm text-brand-ink/85">
            Um link geral para o grupo do condomínio ou um por bloco, com QR para a portaria. Cada cadastro chega aqui para você aprovar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setError(null);
            setOpen(true);
          }}
          className="inline-flex h-12 items-center justify-center rounded-lg bg-gold px-5 font-semibold text-brand hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
        >
          Gerar link
        </button>
      </div>
      <Dialog open={open} title="Gerar link de cadastro dos moradores" onClose={() => setOpen(false)}>
        {result ? (
          <div className="space-y-4" role="status">
            <Alert kind="success">
              Link “{result.label}” pronto. Vale até {fmt(result.expiresAt)}. O endereço só aparece agora: copie, envie ou baixe o QR.
            </Alert>
            <p className="break-all rounded-lg bg-surface-muted p-3 font-mono text-xs">{result.url}</p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={result.url} label="Copiar link" />
              <CopyButton text={msg} label="Copiar mensagem pronta" />
              <a className={buttonSecondary} href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">
                Enviar pelo WhatsApp
              </a>
            </div>
            <LinkQr url={result.url} name={result.label} />
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <Field label="Nome do link" name="label" defaultValue="Geral" error={errors.label} hint="Só você vê. Ex.: Geral, Bloco A, Grupo do WhatsApp" />
            <SelectField label="Quem pode usar" name="structureId" defaultValue="">
              <option value="">Todas as unidades</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  Só {g.name}
                </option>
              ))}
            </SelectField>
            <Field
              label="Validade em dias"
              name="validDays"
              inputMode="numeric"
              defaultValue={String(RESIDENT_LINK_DEFAULT_DAYS)}
              error={errors.validDays}
              hint="Até 90 dias. Você pode revogar antes."
            />
            {error && <Alert kind="error">{error}</Alert>}
            <button type="submit" className={buttonPrimary} disabled={busy}>
              {busy ? 'Gerando…' : 'Gerar link'}
            </button>
          </form>
        )}
      </Dialog>
    </>
  );
}

export function RevokeLinkButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={buttonSecondary}
      disabled={busy}
      aria-label={`Revogar o link ${label}`}
      onClick={async () => {
        setBusy(true);
        await bff('POST', `residents/links/${id}/revoke`);
        setBusy(false);
        router.refresh();
      }}
    >
      {busy ? 'Revogando…' : 'Revogar'}
    </button>
  );
}

/** Cadastro recebido: quem mora, veículos e avisos; aprovar cria tudo de uma vez, recusar pede o motivo. */
export function RegistrationCard({ reg }: { reg: RegistrationListItem }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reasonErr, setReasonErr] = useState<string | undefined>();

  const approve = async () => {
    setBusy(true);
    setError(null);
    const r = await bff<{ people: number; vehicles: number }>('POST', `residents/registrations/${reg.id}/approve`);
    setBusy(false);
    if (r.ok) router.refresh();
    else setError(r.error.message);
  };
  const reject = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = validate(rejectRegistrationSchema, { reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
    if (!v.ok) return setReasonErr(v.errors.reason);
    setBusy(true);
    const r = await bff('POST', `residents/registrations/${reg.id}/reject`, v.data);
    setBusy(false);
    if (r.ok) {
      setRejecting(false);
      router.refresh();
    } else setError(r.error.message);
  };

  return (
    <article className="rounded-2xl border-l-4 border-gold bg-surface p-4 shadow-sm sm:p-5" aria-labelledby={`reg-${reg.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`reg-${reg.id}`} className="text-lg font-semibold">
            {reg.unitLabel}
          </h3>
          <p className="text-sm text-ink-muted">
            Enviado em {fmt(reg.submittedAt)} pelo link “{reg.linkLabel}”
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            reg.status === 'pending' ? 'bg-gold/20 text-brand' : reg.status === 'approved' ? 'bg-success/15 text-success' : 'bg-ink-muted/15 text-ink-muted'
          }`}
        >
          {REGISTRATION_STATUS_LABELS[reg.status]}
        </span>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-accent">Quem mora ({reg.people.length})</p>
          <ul className="space-y-1 text-sm">
            {reg.people.map((p, i) => (
              <li key={i}>
                <span className="font-medium">{p.fullName}</span> · {SIGNUP_RELATION_LABELS[p.relation]}
                {p.isFinancialResponsible && <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">paga a taxa</span>}
                {(p.phone || p.email) && (
                  <span className="block text-ink-muted">{[p.phone ? fmtPhone(p.phone) : null, p.email].filter(Boolean).join(' · ')}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-accent">Veículos ({reg.vehicles.length})</p>
          {reg.vehicles.length === 0 ? (
            <p className="text-sm text-ink-muted">Nenhum</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {reg.vehicles.map((v, i) => (
                <li key={i}>
                  <span className="font-medium">{VEHICLE_KIND_LABELS[v.kind]}</span>
                  {v.plateMasked && <span className="ml-1 font-mono">{v.plateMasked}</span>}
                  {[v.brand, v.model, v.color].filter(Boolean).length > 0 && (
                    <span className="text-ink-muted"> · {[v.brand, v.model, v.color].filter(Boolean).join(' ')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {reg.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm" aria-label="Avisos">
          {reg.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
      {reg.status === 'rejected' && reg.reviewNote && <p className="mt-3 text-sm text-ink-muted">Motivo da recusa: {reg.reviewNote}</p>}
      {error && (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      )}

      {reg.status === 'pending' &&
        (rejecting ? (
          <form onSubmit={reject} noValidate className="mt-4 space-y-3">
            <Field label="Motivo da recusa" name="reason" error={reasonErr} hint="Fica no histórico. Ex.: unidade errada, pessoa não mora aqui." />
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={buttonPrimary} disabled={busy}>
                Confirmar recusa
              </button>
              <button type="button" className={buttonSecondary} onClick={() => setRejecting(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={buttonPrimary} onClick={approve} disabled={busy}>
              {busy ? 'Aprovando…' : 'Aprovar e cadastrar'}
            </button>
            <button type="button" className={buttonSecondary} onClick={() => setRejecting(true)}>
              Recusar
            </button>
          </div>
        ))}
    </article>
  );
}
