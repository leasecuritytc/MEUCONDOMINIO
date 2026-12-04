'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  INTAKE_DEFAULT_DAYS,
  createIntakeRequestSchema,
  intakeRejectRequestSchema,
  intakeReturnRequestSchema,
  type ApproveIntakeResponse,
  type CreateIntakeResponse,
  type IntakeStatus,
} from '@s3c/contracts';
import { CopyButton } from '@/components/finance/copy-button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

/** Link pronto: copiar, abrir no WhatsApp ou mostrar QR (via telefone do próprio superadmin). */
function LinkResult({ link, intro }: { link: CreateIntakeResponse; intro: string }) {
  const msg = `Olá! Para cadastrar o condomínio no MEUCONDOMINIO (SECURITY3C), preencha a ficha do imóvel neste link. Ele vale até ${fmt(link.expiresAt)} e salva sozinho:\n${link.url}`;
  return (
    <div className="space-y-3" role="status">
      <Alert kind="success">
        {intro} Vale até {fmt(link.expiresAt)}. Este link só aparece agora: copie e envie ao síndico.
      </Alert>
      <p className="break-all rounded-lg bg-surface-muted p-3 font-mono text-xs">{link.url}</p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={link.url} label="Copiar link" />
        <CopyButton text={msg} label="Copiar mensagem pronta" />
        <a className={buttonSecondary} href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">
          Enviar pelo WhatsApp
        </a>
      </div>
    </div>
  );
}

export function NewIntakeLink() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CreateIntakeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(createIntakeRequestSchema, {
      label: String(f.get('label') ?? ''),
      contactName: String(f.get('contactName') ?? ''),
      validDays: Number(f.get('validDays') || INTAKE_DEFAULT_DAYS),
    });
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await bff<CreateIntakeResponse>('POST', 'platform/intakes', v.data);
    setBusy(false);
    if (r.ok) {
      setResult(r.data);
      router.refresh();
    } else setError(r.error.message);
  };

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border-b-4 border-gold bg-brand p-5 text-brand-ink shadow-md sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">Cartão de cadastro</p>
          <p className="text-lg font-semibold">Novo condomínio? Envie a ficha do imóvel</p>
          <p className="text-sm text-brand-ink/85">
            O síndico preenche pelo celular: CNPJ, endereço, torres e unidades, áreas de lazer, planta e fotos. Você revisa e aprova; o sistema cria tudo e
            convida o síndico.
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
          Gerar link da ficha
        </button>
      </div>
      <Dialog open={open} title="Gerar link da ficha do imóvel" onClose={() => setOpen(false)}>
        {result ? (
          <LinkResult link={result} intro="Link gerado." />
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <Field name="label" label="Referência interna" placeholder="Ex.: Residencial Jardins — indicação do João" error={errors.label} required />
            <Field name="contactName" label="Nome de quem vai preencher (opcional)" hint="Aparece na saudação da ficha" error={errors.contactName} />
            <Field
              name="validDays"
              label="Validade do link (dias)"
              type="number"
              min={1}
              max={30}
              defaultValue={INTAKE_DEFAULT_DAYS}
              error={errors.validDays}
            />
            {error && <Alert kind="error">{error}</Alert>}
            <button type="submit" className={`${buttonPrimary} w-full`} disabled={busy}>
              {busy ? 'Gerando…' : 'Gerar link'}
            </button>
          </form>
        )}
      </Dialog>
    </>
  );
}

type Action = 'approve' | 'return' | 'reject' | 'revoke' | 'reissue';

/** Ações de revisão da ficha. */
export function IntakeActions({ id, status, expired, canApprove }: { id: string; status: IntakeStatus; expired: boolean; canApprove: boolean }) {
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [link, setLink] = useState<CreateIntakeResponse | null>(null);
  const [approved, setApproved] = useState<ApproveIntakeResponse | null>(null);

  const close = () => {
    setAction(null);
    setError(null);
    setErrors({});
    if (link || approved) router.refresh();
  };

  const run = async (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    const f = e ? new FormData(e.currentTarget) : null;
    setError(null);
    let body: unknown = {};
    if (action === 'return') {
      const v = validate(intakeReturnRequestSchema, { note: String(f?.get('note') ?? ''), extendDays: Number(f?.get('extendDays') || INTAKE_DEFAULT_DAYS) });
      if (!v.ok) return setErrors(v.errors);
      body = v.data;
    }
    if (action === 'reject') {
      const v = validate(intakeRejectRequestSchema, { reason: String(f?.get('reason') ?? '') });
      if (!v.ok) return setErrors(v.errors);
      body = v.data;
    }
    if (action === 'reissue') body = { validDays: Number(f?.get('validDays') || INTAKE_DEFAULT_DAYS) };
    setBusy(true);
    const r = await bff<unknown>('POST', `platform/intakes/${id}/${action}`, body);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (action === 'reissue') return setLink(r.data as CreateIntakeResponse);
    if (action === 'approve') return setApproved(r.data as ApproveIntakeResponse);
    setAction(null);
    router.refresh();
  };

  const editable = status === 'open' || status === 'returned';
  return (
    <div className="flex flex-wrap gap-2">
      {status === 'submitted' && (
        <>
          <button
            type="button"
            className={buttonPrimary}
            onClick={() => setAction('approve')}
            disabled={!canApprove}
            title={canApprove ? undefined : 'Resolva as pendências ou devolva ao síndico'}
          >
            Aprovar e criar condomínio
          </button>
          <button type="button" className={buttonSecondary} onClick={() => setAction('return')}>
            Devolver para correção
          </button>
        </>
      )}
      {editable && (
        <button type="button" className={buttonSecondary} onClick={() => setAction('reissue')}>
          {expired ? 'Gerar novo link (vencido)' : 'Gerar novo link'}
        </button>
      )}
      {(editable || status === 'submitted') && (
        <>
          <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => setAction('reject')}>
            Recusar
          </button>
          <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => setAction('revoke')}>
            Revogar link
          </button>
        </>
      )}

      <Dialog
        open={action !== null}
        title={
          { approve: 'Aprovar a ficha', return: 'Devolver para correção', reject: 'Recusar a ficha', revoke: 'Revogar o link', reissue: 'Gerar novo link' }[
            action ?? 'approve'
          ]
        }
        onClose={close}
      >
        {approved ? (
          <div className="space-y-3" role="status">
            <Alert kind="success">
              Condomínio criado em teste: {approved.createdStructures} {approved.createdStructures === 1 ? 'grupo' : 'grupos'}, {approved.createdUnits} unidades
              e {approved.createdAreas} áreas comuns.
            </Alert>
            <p className="text-sm">Convite do síndico (vale até {fmt(approved.syndicInvite.expiresAt)}). Envie agora; ele só aparece aqui:</p>
            <p className="break-all rounded-lg bg-surface-muted p-3 font-mono text-xs">{approved.syndicInvite.acceptUrl}</p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={approved.syndicInvite.acceptUrl} label="Copiar convite" />
              <a
                className={buttonSecondary}
                href={`https://wa.me/?text=${encodeURIComponent(`Sua ficha foi aprovada! Crie seu acesso ao MEUCONDOMINIO neste link: ${approved.syndicInvite.acceptUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Enviar pelo WhatsApp
              </a>
            </div>
          </div>
        ) : link ? (
          <LinkResult link={link} intro="Novo link gerado; o anterior deixou de valer." />
        ) : (
          <form onSubmit={(e) => void run(e)} noValidate className="space-y-4">
            {action === 'approve' && (
              <p className="text-sm">
                Isto cria o condomínio em teste com a estrutura, as unidades e as áreas comuns da ficha, e gera o convite do síndico. Tudo numa única operação
                auditada.
              </p>
            )}
            {action === 'return' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">O que precisa ser corrigido?</span>
                  <textarea
                    name="note"
                    required
                    minLength={5}
                    maxLength={2000}
                    className="block min-h-[120px] w-full rounded-lg border border-ink-muted/30 bg-surface p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-invalid={Boolean(errors.note)}
                  />
                  {errors.note && <span className="mt-1 block text-sm text-danger">{errors.note}</span>}
                </label>
                <Field name="extendDays" label="Garantir validade por mais (dias)" type="number" min={1} max={30} defaultValue={INTAKE_DEFAULT_DAYS} />
                <p className="text-sm text-ink-muted">O síndico usa o mesmo link e vê a sua observação no topo da ficha.</p>
              </>
            )}
            {action === 'reject' && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Motivo</span>
                <textarea
                  name="reason"
                  required
                  minLength={5}
                  maxLength={2000}
                  className="block min-h-[100px] w-full rounded-lg border border-ink-muted/30 bg-surface p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-invalid={Boolean(errors.reason)}
                />
                {errors.reason && <span className="mt-1 block text-sm text-danger">{errors.reason}</span>}
              </label>
            )}
            {action === 'revoke' && <p className="text-sm">O link deixa de funcionar na hora. O que já foi preenchido fica guardado no histórico.</p>}
            {action === 'reissue' && (
              <>
                <p className="text-sm">O link anterior deixa de valer. O rascunho e os anexos continuam.</p>
                <Field name="validDays" label="Validade (dias)" type="number" min={1} max={30} defaultValue={INTAKE_DEFAULT_DAYS} />
              </>
            )}
            {error && <Alert kind="error">{error}</Alert>}
            <div className="flex justify-end gap-2">
              <button type="button" className={buttonSecondary} onClick={close}>
                Cancelar
              </button>
              <button type="submit" className={buttonPrimary} disabled={busy}>
                {busy ? 'Aguarde…' : { approve: 'Aprovar', return: 'Devolver', reject: 'Recusar', revoke: 'Revogar', reissue: 'Gerar' }[action ?? 'approve']}
              </button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
