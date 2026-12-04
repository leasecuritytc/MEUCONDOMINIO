import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatDateTimeBR, INCIDENT_STATUS_LABELS, RISK_LABELS, type CurrentTenantResponse, type IncidentView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { IncidentForm } from '@/components/lgpd/incident-forms';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Incidentes de segurança — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function IncidentsPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/lgpd/incidentes');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('lgpd.manage')) redirect('/lgpd');
  const list = await apiGet<IncidentView[]>('/lgpd/incidents');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Incidentes de segurança" subtitle="Dados pessoais (LGPD, art. 48)" back="/lgpd" />
      <ul className="space-y-2">
        {(list.ok ? list.data : []).map((i) => (
          <li key={i.id}>
            <Link href={`/lgpd/incidentes/${i.id}`} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <p className="font-medium">
                Nº {i.number} · {i.title}
                {i.deadlineOverdue && <span className="ml-2 text-danger"><span aria-hidden="true">⚠ </span>prazo da ANPD vencido</span>}
              </p>
              <p className="text-sm text-ink-muted">
                {INCIDENT_STATUS_LABELS[i.status]}{i.riskLevel ? ` · risco ${RISK_LABELS[i.riskLevel].toLowerCase()}` : ' · aguardando avaliação'} · ciência em {formatDateTimeBR(i.awareAt)}
                {i.deadlineAt && i.status !== 'closed' && !i.anpdReportedAt ? ` · comunicar à ANPD até ${formatDateTimeBR(i.deadlineAt)}` : ''}
              </p>
            </Link>
          </li>
        ))}
        {list.ok && list.data.length === 0 && <li className="text-sm text-ink-muted">Nenhum incidente registrado.</li>}
      </ul>
      <IncidentForm />
    </main>
  );
}
