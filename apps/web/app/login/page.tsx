import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { LOGIN_ERRORS } from '@/lib/labels';
import { safeReturnTo } from '@/lib/session';

export const metadata: Metadata = { title: 'Entrar — MEUCONDOMINIO' };

export default function LoginPage({ searchParams }: { searchParams: { erro?: string; saiu?: string; returnTo?: string } }) {
  const error = searchParams.erro ? (LOGIN_ERRORS[searchParams.erro] ?? LOGIN_ERRORS.idp) : null;
  const returnTo = searchParams.returnTo ? safeReturnTo(searchParams.returnTo) : undefined;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <section aria-labelledby="login-title" className="w-full max-w-sm rounded-xl bg-surface p-6 shadow-sm sm:p-8">
        <p className="mb-6 text-sm font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
        <h1 id="login-title" className="mb-6 text-2xl font-semibold">
          Entrar
        </h1>
        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
            {error}
          </div>
        )}
        {searchParams.saiu && !error && (
          <div role="status" className="mb-5 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success">
            Você saiu com segurança.
          </div>
        )}
        <LoginForm returnTo={returnTo} />
        <footer className="mt-8 flex justify-center gap-4 text-xs text-ink-muted">
          <a className="underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href="/termos">
            Termos de Uso
          </a>
          <a className="underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href="/privacidade">
            Política de Privacidade
          </a>
        </footer>
      </section>
    </main>
  );
}
