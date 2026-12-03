import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = { title: 'Entrar — S3C Condo' };

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <section aria-labelledby="login-title" className="w-full max-w-sm rounded-xl bg-surface p-6 shadow-sm sm:p-8">
        <p className="mb-6 text-sm font-semibold tracking-wide text-primary">S3C Condo</p>
        <h1 id="login-title" tabIndex={-1} className="mb-6 text-2xl font-semibold">
          Entrar
        </h1>
        <LoginForm />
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
