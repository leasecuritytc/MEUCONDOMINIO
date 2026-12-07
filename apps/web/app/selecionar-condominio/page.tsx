import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { MeResponse } from '@s3c/contracts';
import { LogoutButton } from '@/components/shell/logout-button';
import { apiGet } from '@/lib/api';
import { rolesLabel } from '@/lib/labels';

export const metadata: Metadata = { title: 'Escolha o condomínio — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** Seletor de condomínio (E1.4). Com um único vínculo, entra direto. */
export default async function SelectTenantPage({ searchParams }: { searchParams: { trocar?: string } }) {
  const me = await apiGet<MeResponse>('/me');
  if (!me.ok && me.status === 401) redirect('/login?erro=sessao');

  if (!me.ok) {
    return (
      <Shell>
        <div role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
          {me.error?.code === 'NO_MEMBERSHIP'
            ? 'Seu acesso ainda não foi liberado. Fale com a administração do seu condomínio.'
            : 'Não foi possível carregar seus condomínios. Tente de novo em instantes.'}
        </div>
      </Shell>
    );
  }

  const { memberships, user } = me.data;
  if (memberships.length === 1 && !searchParams.trocar) {
    redirect(`/api/tenant/select?tenantId=${encodeURIComponent(memberships[0]!.tenantId)}`);
  }

  return (
    <Shell name={user.displayName}>
      {user.platformLevel && (
        <a
          href="/superadmin"
          className="mb-4 flex min-h-[44px] items-center justify-center rounded-lg border border-primary/40 px-4 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {user.isPlatformAdmin ? 'Abrir console do superadmin' : 'Abrir console da plataforma'}
        </a>
      )}
      {memberships.length === 0 ? (
        <p className="rounded-lg bg-surface-muted p-4 text-sm">
          {user.isPlatformAdmin
            ? 'Nenhum condomínio cadastrado ainda. Cadastre o primeiro pelo console do superadmin.'
            : user.platformLevel
            ? 'Como admin da plataforma, você trabalha pelo console acima, nas áreas liberadas pelo superadmin.'
            : 'Você ainda não tem vínculo ativo com nenhum condomínio.'}
        </p>
      ) : (
        <ul className="space-y-3" aria-label="Seus condomínios">
          {memberships.map((m) => (
            <li key={m.tenantId}>
              <form method="post" action="/api/tenant/select">
                <input type="hidden" name="tenantId" value={m.tenantId} />
                <button
                  type="submit"
                  className="flex min-h-[64px] w-full items-center justify-between gap-4 rounded-xl border border-ink-muted/20 bg-surface p-4 text-left transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span>
                    <span className="block font-semibold">{m.tenantName}</span>
                    <span className="block text-sm text-ink-muted">{rolesLabel(m.roles)}</span>
                    {m.mfaRequired && (
                      <span className="mt-1 block text-xs text-ink-muted">Exige código do aplicativo autenticador</span>
                    )}
                  </span>
                  <span aria-hidden="true" className="text-primary">
                    →
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

function Shell({ children, name }: { children: React.ReactNode; name?: string }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 py-8">
      <header className="mb-6 flex items-center justify-between">
        <p className="text-sm font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
        <LogoutButton />
      </header>
      <h1 className="mb-1 text-2xl font-semibold">Escolha o condomínio</h1>
      {name && <p className="mb-6 text-sm text-ink-muted">Olá, {name}.</p>}
      {children}
    </main>
  );
}
