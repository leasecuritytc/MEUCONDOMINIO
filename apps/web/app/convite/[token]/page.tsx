import type { Metadata } from 'next';
import type { InvitationPreview } from '@s3c/contracts';
import { AcceptExisting, AcceptNewAccount } from '@/components/invite/accept-forms';
import { apiPublicGet, hasSession } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/labels';

export const metadata: Metadata = { title: 'Convite — MEUCONDOMINIO', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/** Aceite do convite (E1.3). O token na URL é a credencial; a página não vaza o link (no-referrer). */
export default async function InvitePage({ params }: { params: { token: string } }) {
  const res = await apiPublicGet<InvitationPreview>(`/public/invitations/preview?token=${encodeURIComponent(params.token)}`);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <section aria-labelledby="convite-titulo" className="w-full max-w-md rounded-xl bg-surface p-6 shadow-sm sm:p-8">
        <p className="mb-6 text-sm font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
        {!res.ok ? (
          <>
            <h1 id="convite-titulo" className="mb-4 text-2xl font-semibold">
              Convite indisponível
            </h1>
            <div role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
              {res.error?.message ?? 'Não foi possível abrir o convite. Tente de novo em instantes.'}
            </div>
            {res.error?.code === 'INVITE_CONSUMED' && (
              <a href="/login" className="mt-4 inline-block font-medium text-primary underline-offset-2 hover:underline">
                Ir para o login
              </a>
            )}
          </>
        ) : (
          <>
            <h1 id="convite-titulo" className="mb-2 text-2xl font-semibold">
              Você foi convidado(a)
            </h1>
            <p className="mb-6 text-sm text-ink-muted">
              <strong className="text-ink">{res.data.tenantName}</strong> convidou {res.data.emailMasked} como{' '}
              <strong className="text-ink">{ROLE_LABELS[res.data.role]}</strong>. O convite vale até{' '}
              {new Date(res.data.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })}.
            </p>
            {res.data.existingAccount ? (
              <AcceptExisting token={params.token} preview={res.data} loggedIn={await hasSession()} />
            ) : (
              <AcceptNewAccount token={params.token} preview={res.data} />
            )}
          </>
        )}
      </section>
    </main>
  );
}
