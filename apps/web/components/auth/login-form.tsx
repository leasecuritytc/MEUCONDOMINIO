'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { loginRequestSchema } from '@s3c/contracts';

type Status = 'idle' | 'loading' | 'error';
type FieldErrors = Partial<Record<'identifier' | 'password', string>>;

const inputBase =
  'block h-12 w-full rounded-lg border bg-surface px-3 text-base text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';

/**
 * Formulário de login (PRD M01.3). Validação com o schema Zod compartilhado com a API.
 * A integração com o Keycloak (fluxo OIDC com PKCE) é a história E1.1 da sprint S2.
 */
export function LoginForm() {
  const ids = { identifier: useId(), password: useId(), identifierErr: useId(), passwordErr: useId(), banner: useId() };
  const [status, setStatus] = useState<Status>('idle');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const parsed = loginRequestSchema.safeParse({
      identifier: String(data.get('identifier') ?? ''),
      password: String(data.get('password') ?? ''),
    });
    if (!parsed.success) {
      const fe: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === 'identifier' || key === 'password') && !fe[key]) fe[key] = issue.message;
      }
      setErrors(fe);
      setBanner(null);
      (fe.identifier ? identifierRef : passwordRef).current?.focus();
      return;
    }
    setErrors({});
    setStatus('loading');
    try {
      // S2 (E1.1): redirecionar para o Keycloak com login_hint e PKCE.
      await new Promise((r) => setTimeout(r, 400));
      throw new Error('not_implemented');
    } catch {
      setStatus('error');
      setBanner('Não foi possível entrar agora. A integração com o servidor de identidade chega na próxima sprint.');
      if (passwordRef.current) passwordRef.current.value = '';
    }
  }

  const loading = status === 'loading';

  return (
    <form noValidate onSubmit={onSubmit} aria-describedby={banner ? ids.banner : undefined} className="space-y-5">
      {banner && (
        <div id={ids.banner} role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
          {banner}
        </div>
      )}

      <div>
        <label htmlFor={ids.identifier} className="mb-1 block text-sm font-medium">
          E-mail ou CPF
        </label>
        <input
          ref={identifierRef}
          id={ids.identifier}
          name="identifier"
          autoComplete="username"
          inputMode="email"
          aria-invalid={Boolean(errors.identifier)}
          aria-describedby={errors.identifier ? ids.identifierErr : undefined}
          className={`${inputBase} ${errors.identifier ? 'border-danger' : 'border-ink-muted/30'}`}
        />
        {errors.identifier && (
          <p id={ids.identifierErr} className="mt-1 text-sm text-danger">
            {errors.identifier}
          </p>
        )}
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor={ids.password} className="block text-sm font-medium">
            Senha
          </label>
          <a href="/recuperar-senha" className="text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Esqueci minha senha
          </a>
        </div>
        <div className="relative">
          <input
            ref={passwordRef}
            id={ids.password}
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? ids.passwordErr : undefined}
            className={`${inputBase} pr-24 ${errors.password ? 'border-danger' : 'border-ink-muted/30'}`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            aria-controls={ids.password}
            className="absolute inset-y-0 right-0 min-w-[44px] px-3 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {showPassword ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>
        {errors.password && (
          <p id={ids.passwordErr} className="mt-1 text-sm text-danger">
            {errors.password}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        className="flex h-12 w-full items-center justify-center rounded-lg bg-primary font-semibold text-white transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-70"
      >
        {loading ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
