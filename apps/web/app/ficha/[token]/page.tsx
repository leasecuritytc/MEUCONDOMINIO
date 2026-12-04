import type { Metadata } from 'next';
import type { ApiError, IntakePublicView } from '@s3c/contracts';
import { BrandHeader } from '@/components/brand/brand-header';
import { IntakeWizard } from '@/components/intake/intake-wizard';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Ficha do imóvel — MEUCONDOMINIO', referrer: 'no-referrer', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

/** Ficha do imóvel (cartão de cadastro). O token na URL é a credencial; a página não vaza o link (no-referrer). */
export default async function IntakePage({ params }: { params: { token: string } }) {
  const valid = /^[A-Za-z0-9_-]{40,64}$/.test(params.token);
  const res = valid
    ? await fetch(`${env.apiUrl()}/public/intakes/current`, { headers: { 'x-intake-token': params.token }, cache: 'no-store' }).catch(() => null)
    : null;
  const view = res?.ok ? ((await res.json()) as IntakePublicView) : null;
  const error = res && !res.ok ? ((await res.json().catch(() => null)) as ApiError | null) : null;

  if (!view) {
    return (
      <Shell>
        <h1 className="mb-4 text-2xl font-semibold">Link indisponível</h1>
        <div role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          {error?.message ?? 'Não foi possível abrir a ficha. Confira o link recebido ou peça um novo à SECURITY3C.'}
        </div>
      </Shell>
    );
  }

  if (!view.editable) {
    const done = view.status === 'submitted' || view.status === 'approved';
    return (
      <Shell>
        <h1 className="mb-4 text-2xl font-semibold">{done ? 'Ficha recebida' : view.expired ? 'Link expirado' : 'Ficha encerrada'}</h1>
        <div role="status" className={`rounded-lg border p-4 text-sm ${done ? 'border-success/30 bg-success/10' : 'border-warning/30 bg-warning/10'}`}>
          {view.status === 'submitted' && (
            <p>
              Recebemos a ficha em {view.submittedAt ? fmt(view.submittedAt) : '—'}. A equipe SECURITY3C está revisando e vai enviar o convite de acesso ao
              síndico assim que aprovar.
            </p>
          )}
          {view.status === 'approved' && <p>Ficha aprovada. O síndico já recebeu (ou vai receber) o convite de acesso ao MEUCONDOMINIO.</p>}
          {view.status === 'rejected' && <p>Esta ficha foi encerrada pela SECURITY3C. Em caso de dúvida, fale com quem enviou o link.</p>}
          {(view.status === 'open' || view.status === 'returned') && view.expired && (
            <p>Este link venceu em {fmt(view.expiresAt)}. O que você já preencheu está salvo: peça um novo link à SECURITY3C para continuar.</p>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <main className="min-h-dvh pb-28">
      <IntakeWizard token={params.token} initial={view} />
    </main>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-xl bg-surface p-6 shadow-sm sm:p-8">
        <BrandHeader />
        {children}
      </section>
    </main>
  );
}
