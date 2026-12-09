import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { LOGIN_ERRORS } from '@/lib/labels';
import { safeReturnTo } from '@/lib/session';
import { BrandHeader } from '@/components/brand/brand-header';
import { IllustrativeBadge } from '@/components/media/badge';
import { ILLUSTRATIVE_COVER_NIGHT } from '@/components/media/illustrative';

export const metadata: Metadata = { title: 'Entrar — MEUCONDOMINIO' };

export default function LoginPage({ searchParams }: { searchParams: { erro?: string; saiu?: string; returnTo?: string } }) {
  const error = searchParams.erro ? (LOGIN_ERRORS[searchParams.erro] ?? LOGIN_ERRORS.idp) : null;
  const returnTo = searchParams.returnTo ? safeReturnTo(searchParams.returnTo) : undefined;
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside aria-label="Apresentação" className="relative hidden overflow-hidden bg-brand lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ILLUSTRATIVE_COVER_NIGHT.src} alt={ILLUSTRATIVE_COVER_NIGHT.alt} className="absolute inset-0 h-full w-full object-cover" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-brand via-brand/60 to-transparent" />
        <IllustrativeBadge className="absolute right-4 top-4" />
        <div className="absolute inset-x-0 bottom-0 p-10 text-white">
          <p className="text-sm font-semibold uppercase tracking-wider text-gold">MEUCONDOMINIO · SECURITY3C</p>
          <p className="mt-2 max-w-md text-3xl font-semibold leading-tight">Seu condomínio inteiro em um só lugar.</p>
          <p className="mt-2 max-w-md text-white/90">Avisos, chamados, boletos, manutenção e portaria, com segurança e privacidade.</p>
        </div>
      </aside>
      <div className="flex items-center justify-center px-4 py-10">
        <section aria-labelledby="login-title" className="w-full max-w-sm rounded-xl bg-surface p-6 shadow-sm sm:p-8">
          <BrandHeader />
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
      </div>
    </main>
  );
}
