import type { Metadata } from 'next';
import { formatDateTimeBR, INCIDENT_STATUS_LABELS, RISK_LABELS, type IncidentView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Incidentes — Meu Condomínio' };
export const dynamic = 'force-dynamic';

type Row = IncidentView & { tenantId: string; tenantName: string };

export default async function PlatformIncidentsPage() {
  const rows = await platformGet<Row[]>('/platform/incidents', '/superadmin/incidentes');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Incidentes em aberto" subtitle="Dados pessoais, todos os condomínios" back="/superadmin" />
      <ul className="space-y-2">
        {rows.map((i) => (
          <li key={i.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <p className="font-medium">
              {i.tenantName} · nº {i.number} · {i.title}
              {i.deadlineOverdue && <span className="ml-2 text-danger"><span aria-hidden="true">⚠ </span>prazo da ANPD vencido</span>}
            </p>
            <p className="text-sm text-ink-muted">
              {INCIDENT_STATUS_LABELS[i.status]}{i.riskLevel ? ` · risco ${RISK_LABELS[i.riskLevel].toLowerCase()}` : ' · aguardando avaliação'} · ciência em {formatDateTimeBR(i.awareAt)}
              {i.deadlineAt && !i.anpdReportedAt ? ` · prazo ${formatDateTimeBR(i.deadlineAt)}` : ''}
            </p>
          </li>
        ))}
        {rows.length === 0 && <li className="text-sm text-ink-muted">Nenhum incidente em aberto.</li>}
      </ul>
    </main>
  );
}
