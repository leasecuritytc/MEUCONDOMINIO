import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CHARGE_KIND_LABELS, type CurrentTenantResponse, type FinanceSettings, type PeriodView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { PeriodBadge, brl, day } from '@/components/finance/common';
import { PeriodForm } from '@/components/finance/period-form';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Competências — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function PeriodsPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('finance.manage')) redirect('/inicio');
  const [periods, s] = await Promise.all([apiGet<PeriodView[]>('/finance/periods'), apiGet<FinanceSettings>('/finance/settings')]);
  const now = new Date();
  const comp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const due = new Date(now.getFullYear(), now.getMonth(), s.ok ? s.data.dueDay : 10).toISOString().slice(0, 10);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Competências" subtitle="Rateio mensal e emissão dos boletos" back="/financeiro" />
      <PeriodForm defaultCompetence={comp} defaultDue={due} />
      <ul className="space-y-2">
        {(periods.ok ? periods.data : []).map((p) => (
          <li key={p.id}>
            <Link href={`/financeiro/competencias/${p.id}`} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {p.competence} · {p.description}
                </p>
                <PeriodBadge status={p.status} />
              </div>
              <p className="text-sm text-ink-muted">
                {CHARGE_KIND_LABELS[p.kind]} · {brl(p.totalCents)} · vence {day(p.dueDate)} · {p.charges.total} cobranças, {p.charges.paid} pagas, {p.charges.open} em aberto
                {p.charges.failed ? `, ${p.charges.failed} com falha` : ''}
              </p>
            </Link>
          </li>
        ))}
        {periods.ok && periods.data.length === 0 && <li className="text-sm text-ink-muted">Nenhuma competência ainda.</li>}
      </ul>
    </main>
  );
}
