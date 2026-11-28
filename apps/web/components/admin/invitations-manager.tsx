'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  INVITABLE_ROLES,
  canInviteRole,
  createInvitationRequestSchema,
  type CreateInvitationResponse,
  type InvitationListItem,
  type InvitationStatus,
  type Role,
} from '@s3c/contracts';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { ROLE_LABELS } from '@/lib/labels';

const STATUS: Record<InvitationStatus, string> = { pending: 'Pendente', accepted: 'Aceito', expired: 'Expirado', revoked: 'Revogado' };

/** Criar, copiar e revogar convites (E1.3). O envio por e-mail chega com o motor de notificações (S5). */
export function InvitationsManager({ roles, initial }: { roles: Role[]; initial: InvitationListItem[] }) {
  const allowed = INVITABLE_ROLES.filter((r) => canInviteRole(roles, r));
  const [items, setItems] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateInvitationResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    const r = await bff<InvitationListItem[]>('GET', 'invitations');
    if (r.ok) setItems(r.data);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const parsed = createInvitationRequestSchema.safeParse({ email: f.get('email'), role: f.get('role') });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      if (errs.email) emailRef.current?.focus();
      return;
    }
    setErrors({});
    setBanner(null);
    setLoading(true);
    const r = await bff<CreateInvitationResponse>('POST', 'invitations', parsed.data);
    setLoading(false);
    if (!r.ok) {
      setBanner(r.error.message);
      setErrors(r.error.fields ?? {});
      return;
    }
    setCreated(r.data);
    setCopied(false);
    form.reset();
    await refresh();
  }

  async function revoke(id: string) {
    const r = await bff<null>('POST', `invitations/${id}/revoke`);
    if (r.ok) await refresh();
    else setBanner(r.error.message);
  }

  async function copy() {
    if (!created) return;
    await navigator.clipboard.writeText(created.acceptUrl).catch(() => undefined);
    setCopied(true);
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="novo-convite" className="rounded-xl bg-surface p-4 sm:p-6">
        <h2 id="novo-convite" className="mb-4 text-lg font-semibold">
          Novo convite
        </h2>
        <form noValidate onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-[1fr_200px_auto] sm:items-end">
          <Field ref={emailRef} label="E-mail" name="email" type="email" autoComplete="off" error={errors.email} />
          <SelectField label="Papel" name="role" defaultValue="owner" error={errors.role}>
            {allowed.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <button type="submit" disabled={loading} aria-busy={loading} className={buttonPrimary}>
            {loading ? 'Gerando…' : 'Convidar'}
          </button>
        </form>
        <div className="mt-4 space-y-3" aria-live="polite">
          {banner && <Alert kind="error">{banner}</Alert>}
          {created && (
            <Alert kind="success">
              <p className="mb-2 font-medium">Convite criado. Envie este link para a pessoa (vale 72 horas, uso único):</p>
              <p className="break-all rounded bg-surface p-2 font-mono text-xs text-ink">{created.acceptUrl}</p>
              <button type="button" onClick={copy} className={`${buttonSecondary} mt-2`}>
                {copied ? 'Link copiado' : 'Copiar link'}
              </button>
            </Alert>
          )}
        </div>
      </section>

      <section aria-labelledby="lista-convites">
        <h2 id="lista-convites" className="mb-3 text-lg font-semibold">
          Convites enviados
        </h2>
        {items.length === 0 ? (
          <p className="text-sm text-ink-muted">Nenhum convite ainda.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/15 rounded-xl bg-surface">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                <div className="min-w-0">
                  <p className="truncate font-medium">{i.email}</p>
                  <p className="text-sm text-ink-muted">
                    {ROLE_LABELS[i.role]} · <span>{STATUS[i.status]}</span>
                  </p>
                </div>
                {i.status === 'pending' && (
                  <button type="button" onClick={() => revoke(i.id)} className={buttonSecondary} aria-label={`Revogar convite de ${i.email}`}>
                    Revogar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
