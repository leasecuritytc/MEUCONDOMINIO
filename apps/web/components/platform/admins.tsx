'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PLATFORM_SCOPES, PLATFORM_SCOPE_LABELS, platformAdminInputSchema, platformAdminRevokeSchema, platformAdminScopesSchema, type CreatePlatformAdminResponse, type PlatformScope } from '@s3c/contracts';
import { Alert, Checkbox, Field, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

function ScopeChecks({ name, defaults, error }: { name: string; defaults: readonly PlatformScope[]; error?: string }) {
  return (
    <fieldset className="space-y-1">
      <legend className="mb-1 text-sm font-medium">O que esta pessoa pode fazer</legend>
      {PLATFORM_SCOPES.map((s) => (
        <Checkbox
          key={s}
          name={name}
          value={s}
          defaultChecked={defaults.includes(s)}
          label={
            <>
              <strong>{PLATFORM_SCOPE_LABELS[s].title}</strong>
              <span className="block text-ink-muted">{PLATFORM_SCOPE_LABELS[s].description}</span>
            </>
          }
        />
      ))}
      {error && <p className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}

/** Cria admin subordinado. A senha provisória aparece uma única vez. */
export function CreateAdminForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; password: string | null } | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const v = validate(platformAdminInputSchema, { email: f.get('email'), displayName: f.get('displayName'), scopes: f.getAll('scopes') });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setErr(null);
    const r = await bff<CreatePlatformAdminResponse>('POST', 'platform/admins', v.data);
    if (!r.ok) return setErr(r.error.message);
    setDone({ email: v.data.email, password: r.data.temporaryPassword });
    form.reset();
    router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">Novo admin subordinado</h2>
      {err && <Alert kind="error">{err}</Alert>}
      {done && (
        <Alert kind="success">
          {done.password ? (
            <>
              Acesso criado para <strong>{done.email}</strong>. Senha provisória (aparece só agora, anote e entregue pessoalmente):{' '}
              <code className="select-all rounded bg-surface px-1 font-mono text-ink">{done.password}</code>. No primeiro login a pessoa troca a senha e cadastra o autenticador.
            </>
          ) : (
            <>
              Acesso liberado para <strong>{done.email}</strong>, que já tinha conta: entra com a senha que já usa.
            </>
          )}
        </Alert>
      )}
      <Field name="displayName" label="Nome" autoComplete="off" error={errors.displayName} />
      <Field name="email" type="email" label="E-mail" autoComplete="off" error={errors.email} />
      <ScopeChecks name="scopes" defaults={[]} error={errors.scopes} />
      <button className={buttonPrimary}>Criar acesso</button>
    </form>
  );
}

export function AdminRowActions({ userId, scopes }: { userId: string; scopes: PlatformScope[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<'none' | 'scopes' | 'revoke'>('none');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function saveScopes(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(platformAdminScopesSchema, { scopes: new FormData(e.currentTarget).getAll('scopes') });
    if (!v.ok) return setErrors(v.errors);
    const r = await bff('POST', `platform/admins/${userId}/scopes`, v.data);
    if (!r.ok) return setErr(r.error.message);
    setMode('none');
    router.refresh();
  }
  async function revoke(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(platformAdminRevokeSchema, { reason: new FormData(e.currentTarget).get('reason') });
    if (!v.ok) return setErrors(v.errors);
    const r = await bff('POST', `platform/admins/${userId}/revoke`, v.data);
    if (!r.ok) return setErr(r.error.message);
    router.refresh();
  }
  return (
    <div className="mt-2 space-y-2">
      {err && <Alert kind="error">{err}</Alert>}
      {mode === 'none' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} onClick={() => setMode('scopes')}>
            Alterar acessos
          </button>
          <button type="button" className={buttonSecondary} onClick={() => setMode('revoke')}>
            Revogar
          </button>
        </div>
      )}
      {mode === 'scopes' && (
        <form onSubmit={saveScopes} noValidate className="space-y-2">
          <ScopeChecks name="scopes" defaults={scopes} error={errors.scopes} />
          <div className="flex gap-2">
            <button className={buttonSecondary}>Salvar acessos</button>
            <button type="button" className={buttonSecondary} onClick={() => setMode('none')}>
              Voltar
            </button>
          </div>
        </form>
      )}
      {mode === 'revoke' && (
        <form onSubmit={revoke} noValidate className="space-y-2">
          <Field name="reason" label="Motivo da revogação" error={errors.reason} />
          <div className="flex gap-2">
            <button className={buttonSecondary}>Confirmar revogação</button>
            <button type="button" className={buttonSecondary} onClick={() => setMode('none')}>
              Voltar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
