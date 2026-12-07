import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDateTimeBR, formatReportValue, type PlatformDashboard } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Dashboard — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = { provisioning: 'Em cadastro', trial: 'Em teste', active: 'Ativo', suspended: 'Suspenso', cancelled: 'Cancelado' };

function Tile({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <span className="block text-sm text-ink-muted">{label}</span>
      <span className="block text-2xl font-semibold tabular-nums">{value}</span>
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
      {body}
    </Link>
  ) : (
    <div className="rounded-xl border border-ink-muted/20 bg-surface p-4">{body}</div>
  );
}

/** Dashboard consolidado de todos os condomínios: exclusivo do superadmin único (ADR-0022). */
export default async function DashboardPage() {
  await requireSuperadmin();
  const d = await platformGet<PlatformDashboard>('/platform/reports/dashboard', '/superadmin/dashboard');
  const c = (v: number) => formatReportValue(v, 'count');
  const money = (v: number) => formatReportValue(v, 'cents');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl space-y-6 px-4 py-8">
      <PageHeader title="Dashboard" subtitle={`Todos os condomínios · atualizado em ${formatDateTimeBR(d.generatedAt)}`} back="/superadmin" />
      <section aria-labelledby="visao" className="space-y-3">
        <h2 id="visao" className="text-lg font-semibold">Visão geral</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Tile label="Contratantes" value={c(d.tenants.total)} href="/superadmin" />
          <Tile label="Unidades contratadas" value={c(d.tenants.contractedUnits)} />
          <Tile label="Unidades cadastradas" value={c(d.totals.activeUnits)} />
          <Tile label="Pessoas cadastradas" value={c(d.totals.activePeople)} />
          <Tile label="Chamados em aberto" value={c(d.totals.openTickets)} />
          <Tile label="OS em andamento" value={c(d.totals.openWorkOrders)} />
          <Tile label="Recebido no mês (condomínios)" value={money(d.totals.receivedMonthCents)} />
          <Tile label={`Vencido e não pago (${c(d.totals.overdueCharges)} cobranças)`} value={money(d.totals.overdueCents)} />
          <Tile label="Solicitações de relatório" value={c(d.totals.pendingReportRequests)} href="/superadmin/relatorios" />
          <Tile label="Pedidos LGPD em aberto" value={c(d.totals.openLgpdRequests)} />
          <Tile label="Incidentes em aberto" value={c(d.totals.openIncidents)} href="/superadmin/incidentes" />
          <Tile label="Admins subordinados ativos" value={c(d.totals.activePlatformAdmins)} href="/superadmin/admins" />
        </div>
        <p className="text-sm text-ink-muted">
          Contratantes por situação: {Object.entries(d.tenants.byStatus).map(([k, v]) => `${STATUS[k] ?? k} ${v}`).join(' · ') || 'nenhum'}
        </p>
      </section>
      <section aria-labelledby="por-condominio" className="space-y-3">
        <h2 id="por-condominio" className="text-lg font-semibold">Por condomínio</h2>
        <div className="overflow-x-auto rounded-xl bg-surface">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Indicadores por condomínio</caption>
            <thead className="border-b border-ink-muted/15 text-ink-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Condomínio</th>
                <th scope="col" className="p-3 font-medium">Situação</th>
                <th scope="col" className="p-3 text-right font-medium">Unidades</th>
                <th scope="col" className="p-3 text-right font-medium">Chamados</th>
                <th scope="col" className="p-3 text-right font-medium">OS</th>
                <th scope="col" className="p-3 text-right font-medium">Vencido</th>
                <th scope="col" className="p-3 text-right font-medium">Relatórios</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-muted/10">
              {d.perTenant.map((t) => (
                <tr key={t.tenantId}>
                  <th scope="row" className="p-3 font-medium">{t.legalName}</th>
                  <td className="p-3">{STATUS[t.status] ?? t.status}</td>
                  <td className="p-3 text-right tabular-nums">{c(t.activeUnits)} / {c(t.contractedUnits)}</td>
                  <td className="p-3 text-right tabular-nums">{c(t.openTickets)}</td>
                  <td className="p-3 text-right tabular-nums">{c(t.openWorkOrders)}</td>
                  <td className="p-3 text-right tabular-nums">{money(t.overdueCents)}</td>
                  <td className="p-3 text-right tabular-nums">{c(t.pendingReportRequests)}</td>
                </tr>
              ))}
              {d.perTenant.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-3 text-ink-muted">Nenhum contratante cadastrado.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
