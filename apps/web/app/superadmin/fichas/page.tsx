import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { INTAKE_STATUS_LABELS, type IntakeListItem } from '@s3c/contracts';
import { NewIntakeLink } from '@/components/intake/admin';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Fichas do imóvel — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Sao_Paulo' });

const TONE: Record<string, string> = {
  open: 'bg-primary/10 text-primary',
  returned: 'bg-warning/15 text-warning',
  submitted: 'bg-accent/15 text-ink',
  approved: 'bg-success/15 text-success',
  rejected: 'bg-ink-muted/15 text-ink-muted',
  revoked: 'bg-ink-muted/15 text-ink-muted',
  expired: 'bg-danger/10 text-danger',
};

/** Cartão de cadastro: o superadmin gera o link da ficha, acompanha o preenchimento e aprova. */
export default async function IntakesPage() {
  const res = await apiGet<IntakeListItem[]>('/platform/intakes');
  if (!res.ok) {
    if (res.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/superadmin/fichas');
    redirect('/selecionar-condominio?trocar=1');
  }
  const list = res.data;
  const count = (s: string) => list.filter((i) => i.status === s && !i.expired).length;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Fichas do imóvel" subtitle="Cartão de cadastro enviado ao síndico por link" back="/superadmin" />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Aguardando síndico', count('open') + count('returned')],
          ['Para revisar', count('submitted')],
          ['Aprovadas', count('approved')],
          ['Links vencidos', list.filter((i) => i.expired).length],
        ].map(([label, n]) => (
          <div key={label as string} className="rounded-xl border-t-4 border-gold bg-surface p-4 shadow-sm">
            <p className="text-sm text-ink-muted">{label}</p>
            <p className="text-3xl font-semibold tabular-nums text-primary">{n}</p>
          </div>
        ))}
      </div>

      <NewIntakeLink />

      {list.length === 0 ? (
        <p className="mt-6 text-sm text-ink-muted">Nenhuma ficha ainda. Gere o primeiro link acima e envie ao síndico.</p>
      ) : (
        <ul className="mt-6 space-y-2">
          {list.map((i) => {
            const st = i.expired ? 'expired' : i.status;
            return (
              <li key={i.id}>
                <Link
                  href={`/superadmin/fichas/${i.id}`}
                  className="flex flex-col gap-2 rounded-xl bg-surface p-4 shadow-sm transition hover:ring-2 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:flex-row sm:items-center"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{i.legalName || i.label}</span>
                    <span className="block truncate text-sm text-ink-muted">
                      {i.legalName ? `${i.label} · ` : ''}
                      {i.contactName ? `${i.contactName} · ` : ''}criada em {fmt(i.createdAt)}
                      {i.totalUnits > 0 ? ` · ${i.totalUnits} unidades` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-3 sm:w-64">
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
                      <span className="block h-full rounded-full bg-gradient-to-r from-primary to-accent" style={{ width: `${i.progress}%` }} />
                    </span>
                    <span className="w-10 text-right text-sm tabular-nums">{i.progress}%</span>
                  </span>
                  <span className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${TONE[st]}`}>{INTAKE_STATUS_LABELS[st]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
