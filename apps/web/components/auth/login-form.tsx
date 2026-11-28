'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { loginStartSchema } from '@s3c/contracts';

const inputBase =
  'block h-12 w-full rounded-lg border bg-surface px-3 text-base text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';

/**
 * Primeira etapa do login (PRD M01.3, E1.1): identificador validado com o schema compartilhado.
 * A senha e o código do autenticador são digitados no servidor de identidade (Keycloak),
 * nunca nesta aplicação: assim o bloqueio progressivo e o MFA ficam centralizados.
 */
export function LoginForm({ returnTo }: { returnTo?: string }) {
  const ids = { identifier: useId(), identifierErr: useId(), hint: useId() };
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const parsed = loginStartSchema.safeParse({ identifier: String(new FormData(e.currentTarget).get('identifier') ?? '') });
    if (!parsed.success) {
      e.preventDefault();
      setError(parsed.error.issues[0]?.message ?? 'Informe um e-mail ou CPF válido');
      ref.current?.focus();
      return;
    }
    setError(null);
    setLoading(true);
  }

  return (
    <form noValidate method="post" action="/api/auth/login" onSubmit={onSubmit} className="space-y-5">
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      <div>
        <label htmlFor={ids.identifier} className="mb-1 block text-sm font-medium">
          E-mail ou CPF
        </label>
        <input
          ref={ref}
          id={ids.identifier}
          name="identifier"
          autoComplete="username"
          inputMode="email"
          autoFocus
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${ids.identifierErr} ${ids.hint}` : ids.hint}
          className={`${inputBase} ${error ? 'border-danger' : 'border-ink-muted/30'}`}
        />
        {error && (
          <p id={ids.identifierErr} className="mt-1 text-sm text-danger">
            {error}
          </p>
        )}
        <p id={ids.hint} className="mt-2 text-sm text-ink-muted">
          Na próxima tela você digita sua senha com segurança.
        </p>
      </div>

      <button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        className="flex h-12 w-full items-center justify-center rounded-lg bg-primary font-semibold text-white transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-70"
      >
        {loading ? 'Abrindo…' : 'Continuar'}
      </button>
    </form>
  );
}
