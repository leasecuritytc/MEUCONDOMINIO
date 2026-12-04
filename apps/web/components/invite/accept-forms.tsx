'use client';

import { useRef, useState, type FormEvent } from 'react';
import { acceptExistingInvitationSchema, acceptInvitationRequestSchema, type InvitationPreview } from '@s3c/contracts';
import { Alert, Checkbox, Field, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

type Errors = Record<string, string>;

function TermsChecks({ errors }: { errors: Errors }) {
  return (
    <fieldset className="space-y-1">
      <legend className="sr-only">Termos</legend>
      <Checkbox
        name="acceptTerms"
        error={errors.acceptTerms}
        label={
          <>
            Li e aceito os{' '}
            <a href="/termos" target="_blank" className="font-medium text-primary underline">
              Termos de Uso
            </a>
          </>
        }
      />
      <Checkbox
        name="acceptPrivacy"
        error={errors.acceptPrivacy}
        label={
          <>
            Li e aceito a{' '}
            <a href="/privacidade" target="_blank" className="font-medium text-primary underline">
              Política de Privacidade
            </a>
          </>
        }
      />
    </fieldset>
  );
}

function issuesToErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Errors {
  const e: Errors = {};
  for (const i of issues) e[String(i.path[0] ?? '_')] ??= i.message;
  return e;
}

/** Primeiro acesso: nome, CPF (opcional), senha e aceite dos termos. */
export function AcceptNewAccount({ token, preview }: { token: string; preview: InvitationPreview }) {
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const input = {
      token,
      displayName: String(f.get('displayName') ?? ''),
      cpf: String(f.get('cpf') ?? ''),
      password: String(f.get('password') ?? ''),
      passwordConfirm: String(f.get('passwordConfirm') ?? ''),
      acceptTerms: f.get('acceptTerms') === 'on',
      acceptPrivacy: f.get('acceptPrivacy') === 'on',
      termsVersion: preview.termsVersion,
      privacyVersion: preview.privacyVersion,
    };
    const parsed = acceptInvitationRequestSchema.safeParse(input);
    if (!parsed.success) {
      const errs = issuesToErrors(parsed.error.issues);
      setErrors(errs);
      setBanner(null);
      formRef.current?.querySelector<HTMLElement>(`[name="${Object.keys(errs)[0]}"]`)?.focus();
      return;
    }
    setErrors({});
    setLoading(true);
    const res = await bff<{ mfaRequired: boolean }>('POST', 'public/invitations/accept', input);
    setLoading(false);
    if (res.ok) {
      setDone(true);
      return;
    }
    setErrors(res.error.fields ?? {});
    setBanner(res.error.message);
    const pw = formRef.current?.querySelector<HTMLInputElement>('[name=password]');
    const pc = formRef.current?.querySelector<HTMLInputElement>('[name=passwordConfirm]');
    if (pw) pw.value = '';
    if (pc) pc.value = '';
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Alert kind="success">Sua conta foi criada.</Alert>
        {preview.mfaRequired && (
          <p className="text-sm">
            No primeiro login você vai configurar um aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou FreeOTP).
            Tenha o celular em mãos.
          </p>
        )}
        <a href="/login" className={`${buttonPrimary} w-full`}>
          Entrar
        </a>
      </div>
    );
  }

  return (
    <form ref={formRef} noValidate onSubmit={onSubmit} className="space-y-4">
      {banner && <Alert kind="error">{banner}</Alert>}
      <Field label="Nome completo" name="displayName" autoComplete="name" error={errors.displayName} />
      <Field label="CPF (opcional)" name="cpf" inputMode="numeric" autoComplete="off" error={errors.cpf} hint="Com o CPF você também pode entrar digitando ele." />
      <Field label="Crie uma senha" name="password" type="password" autoComplete="new-password" error={errors.password} hint="Pelo menos 10 caracteres, diferente do seu e-mail e do seu CPF." />
      <Field label="Repita a senha" name="passwordConfirm" type="password" autoComplete="new-password" error={errors.passwordConfirm} />
      <TermsChecks errors={errors} />
      <button type="submit" disabled={loading} aria-busy={loading} className={`${buttonPrimary} w-full`}>
        {loading ? 'Criando conta…' : 'Criar conta e aceitar'}
      </button>
    </form>
  );
}

/** Quem já tem conta: entra e aceita com um clique (e os termos). */
export function AcceptExisting({ token, preview, loggedIn }: { token: string; preview: InvitationPreview; loggedIn: boolean }) {
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!loggedIn) {
    return (
      <div className="space-y-4">
        <p className="text-sm">Você já tem conta no Meu Condomínio. Entre para aceitar o convite.</p>
        <a href={`/login?returnTo=${encodeURIComponent(`/convite/${token}`)}`} className={`${buttonPrimary} w-full`}>
          Entrar para aceitar
        </a>
      </div>
    );
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const input = {
      token,
      acceptTerms: f.get('acceptTerms') === 'on',
      acceptPrivacy: f.get('acceptPrivacy') === 'on',
      termsVersion: preview.termsVersion,
      privacyVersion: preview.privacyVersion,
    };
    const parsed = acceptExistingInvitationSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setLoading(true);
    const res = await bff<{ tenantId: string }>('POST', 'invitations/accept-existing', input);
    setLoading(false);
    if (res.ok) {
      window.location.href = '/selecionar-condominio?trocar=1';
      return;
    }
    setBanner(res.error.message);
  }

  return (
    <form noValidate onSubmit={onSubmit} className="space-y-4">
      {banner && <Alert kind="error">{banner}</Alert>}
      <TermsChecks errors={errors} />
      <button type="submit" disabled={loading} aria-busy={loading} className={`${buttonPrimary} w-full`}>
        {loading ? 'Aceitando…' : 'Aceitar convite'}
      </button>
    </form>
  );
}
