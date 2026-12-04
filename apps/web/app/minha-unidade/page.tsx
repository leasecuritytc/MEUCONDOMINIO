import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, MyUnitSummary, TenantProfileView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Minha unidade — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function MyUnitsPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('own_unit.read')) redirect('/inicio');
  const units = await apiGet<MyUnitSummary[]>('/me/units');
  const list = units.ok ? units.data : [];
  if (list.length === 1) redirect(`/minha-unidade/${list[0]!.id}`);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Minha unidade" subtitle={me.data.tenant?.legalName} />
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-ink-muted/30 p-6 text-center text-sm text-ink-muted">Sua conta ainda não está ligada a uma unidade. Fale com a administração.</div>
      ) : (
        <ul className="grid gap-3">
          {list.map((u) => (
            <li key={u.id}>
              <Link href={`/minha-unidade/${u.id}`} className="block min-h-11 rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className="font-medium">{[u.structurePath, u.code].filter(Boolean).join(' › ')}</span>
                {u.reviewRequested && <span className="ml-2 rounded border border-warning/50 px-2 py-0.5 text-xs text-warning">Confirmação pedida</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
