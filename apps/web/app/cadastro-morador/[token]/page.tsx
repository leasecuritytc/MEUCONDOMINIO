import type { Metadata } from 'next';
import type { ApiError, ResidentLinkPublicView } from '@s3c/contracts';
import { BrandHeader } from '@/components/brand/brand-header';
import { ResidentSignupForm } from '@/components/residents/signup-form';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Cadastro de moradores — MEUCONDOMINIO', referrer: 'no-referrer', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Cadastro do morador por link (etapa 2 do cartão de cadastro). O token na URL é a credencial. */
export default async function ResidentSignupPage({ params }: { params: { token: string } }) {
  const valid = /^[A-Za-z0-9_-]{40,64}$/.test(params.token);
  const res = valid
    ? await fetch(`${env.apiUrl()}/public/resident-signup`, { headers: { 'x-resident-token': params.token }, cache: 'no-store' }).catch(() => null)
    : null;
  const view = res?.ok ? ((await res.json()) as ResidentLinkPublicView) : null;
  const error = res && !res.ok ? ((await res.json().catch(() => null)) as ApiError | null) : null;

  if (!view) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <section className="w-full max-w-md rounded-2xl border-t-4 border-gold bg-surface p-6 shadow-sm sm:p-8">
          <BrandHeader />
          <h1 className="mb-4 text-2xl font-semibold">Link indisponível</h1>
          <div role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
            {error?.message ?? 'Não foi possível abrir o cadastro. Confira o link recebido ou peça um novo ao síndico.'}
          </div>
        </section>
      </main>
    );
  }
  return (
    <main className="min-h-dvh pb-16">
      <ResidentSignupForm token={params.token} view={view} />
    </main>
  );
}
