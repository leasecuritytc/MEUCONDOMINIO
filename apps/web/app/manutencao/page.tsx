import type { Metadata } from 'next';
import Link from 'next/link';
import type { MaintenanceKpis, MaintenanceSettings } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { Stat, navLink } from '@/components/maintenance/common';
import { SettingsForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Manutenção — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function MaintenancePage() {
  const me = await requireMaintenance('/manutencao');
  const [k, s] = await Promise.all([apiGet<MaintenanceKpis>('/maintenance/kpis'), apiGet<MaintenanceSettings>('/maintenance/settings')]);
  const kp = k.ok ? k.data : null;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Manutenção" subtitle={me.tenant?.legalName} />
      {kp && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="OS em aberto" value={kp.openOrders} />
          <Stat label="Aguardando aprovação" value={kp.awaitingApproval} />
          <Stat label="Preventivas atrasadas" value={kp.overduePreventive} warn={kp.overduePreventive > 0} />
          <Stat label="Documentos vencidos" value={kp.documentsExpired} warn={kp.documentsExpired > 0} />
          <Stat label="Documentos vencendo (60 d)" value={kp.documentsExpiring} />
          <Stat label="Concluídas em 30 dias" value={kp.completed30d} />
          <Stat label="Nota média dos fornecedores" value={kp.avgRating === null ? '—' : `${kp.avgRating} de 5`} />
        </dl>
      )}
      <nav aria-label="Manutenção" className="flex flex-wrap gap-2">
        <Link href="/manutencao/ordens" className={navLink}>Ordens de serviço</Link>
        <Link href="/manutencao/planos" className={navLink}>Planos e agenda</Link>
        <Link href="/manutencao/ativos" className={navLink}>Ativos</Link>
        <Link href="/manutencao/fornecedores" className={navLink}>Fornecedores</Link>
        <Link href="/manutencao/conformidade" className={navLink}>Conformidade</Link>
      </nav>
      {s.ok && <SettingsForm settings={s.data} />}
    </main>
  );
}
