import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Role } from '@s3c/contracts';
import { Brand } from '@/components/shell/brand';
import { apiGet } from '@/lib/api';
import { rolesLabel } from '@/lib/labels';

export const metadata: Metadata = { title: 'Visão de apoio — Meu Condomínio' };
export const dynamic = 'force-dynamic';

interface Users {
  users: Array<{ id: string; displayName: string; roles: Role[]; units: number }>;
}

export default async function ApoioPage({ searchParams }: { searchParams: { erro?: string } }) {
  const res = await apiGet<Users>('/support/users', { viewAs: false });
  if (!res.ok) {
    if (res.status === 401) redirect('/login?erro=sessao');
    if (res.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/apoio');
    if (res.error?.code === 'TENANT_REQUIRED' || res.error?.code === 'NO_MEMBERSHIP') redirect('/selecionar-condominio?trocar=1');
    return (
      <main className="mx-auto min-h-dvh max-w-3xl px-4 py-8">
        <Brand />
        <h1 className="mt-6 text-2xl font-semibold">Visão de apoio</h1>
        <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-surface p-4 text-sm">
          Só o superadmin usa a visão de apoio.
        </p>
        <Link href="/inicio" className="mt-4 inline-flex min-h-[44px] items-center font-medium text-primary underline">
          Voltar ao início
        </Link>
      </main>
    );
  }
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 py-8">
      <Brand />
      <h1 className="mt-6 text-2xl font-semibold">Visão de apoio</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Veja o sistema como um morador, síndico ou outro usuário deste condomínio para entender um problema. É somente leitura: nada é alterado e o início e o fim de cada visão ficam na auditoria.
      </p>
      {searchParams.erro && (
        <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-surface p-3 text-sm">
          Não foi possível abrir essa visão. Tente de novo.
        </p>
      )}
      {res.data.users.length === 0 ? (
        <p className="mt-6 rounded-xl border border-ink-muted/20 bg-surface p-4 text-sm">Este condomínio ainda não tem usuários com vínculo ativo.</p>
      ) : (
        <ul className="mt-6 grid gap-3">
          {res.data.users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
              <span>
                <span className="block font-semibold">{u.displayName}</span>
                <span className="block text-sm text-ink-muted">
                  {rolesLabel(u.roles)}
                  {u.units > 0 ? ` · ${u.units} ${u.units === 1 ? 'unidade' : 'unidades'}` : ''}
                </span>
              </span>
              <form method="post" action="/api/apoio">
                <input type="hidden" name="userId" value={u.id} />
                <button type="submit" className="min-h-[44px] rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2">
                  Ver como {u.displayName.split(' ')[0]}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <Link href="/inicio" className="mt-6 inline-flex min-h-[44px] items-center font-medium text-primary underline">
        Voltar ao início
      </Link>
    </main>
  );
}
