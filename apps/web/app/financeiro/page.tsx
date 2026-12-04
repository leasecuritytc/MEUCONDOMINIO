import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, FinanceOverview, PendingFine } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { brl, Stat } from '@/components/finance/common';
import { ConnectionPanel, SettingsPanel } from '@/components/finance/connection-panel';
import { FinesPanel } from '@/components/finance/fines-panel';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Financeiro — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function FinancePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/financeiro');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('finance.manage')) redirect(me.data.permissions.includes('finance.read_own') ? '/minhas-cobrancas' : '/inicio');
  const [ov, fines] = await Promise.all([apiGet<FinanceOverview>('/finance/overview'), apiGet<PendingFine[]>('/finance/fines')]);
  if (!ov.ok) redirect('/inicio');
  const o = ov.data;
  const nav = 'flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent hover:border-primary';
  const now = new Date();
  const due = new Date(now.getFullYear(), now.getMonth() + 1, o.settings.dueDay).toISOString().slice(0, 10);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Financeiro" subtitle={me.data.tenant?.legalName} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Em aberto" value={brl(o.openCents)} />
        <Stat label="Em atraso" value={brl(o.overdueCents)} />
        <Stat label="Recebido no mês" value={brl(o.receivedMonthCents)} />
        <Stat label="Multas a lançar" value={o.pendingFines} />
      </dl>
      <nav aria-label="Financeiro" className="flex flex-wrap gap-2">
        <Link href="/financeiro/competencias" className={nav}>
          Competências e cobranças
        </Link>
        <Link href="/financeiro/inadimplencia" className={nav}>
          Inadimplência
        </Link>
      </nav>
      <ConnectionPanel connection={o.connection} devMock={process.env.ASAAS_MOCK === '1'} />
      <FinesPanel fines={fines.ok ? fines.data : []} defaultDue={due} />
      <SettingsPanel settings={o.settings} />
    </main>
  );
}
