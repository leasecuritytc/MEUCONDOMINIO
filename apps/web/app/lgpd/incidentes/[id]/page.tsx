import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { formatDateTimeBR, INCIDENT_DATA_LABELS, INCIDENT_NATURE_LABELS, INCIDENT_STATUS_LABELS, INCIDENT_SUBJECT_LABELS, RISK_LABELS, type CurrentTenantResponse, type IncidentEvent, type IncidentView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { IncidentActions, ReportButton } from '@/components/lgpd/incident-forms';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Incidente — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function IncidentPage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    if (me.error?.code === 'MFA_REQUIRED') redirect(`/api/auth/login?aal=2&returnTo=/lgpd/incidentes/${params.id}`);
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('lgpd.manage')) redirect('/lgpd');
  const res = await apiGet<{ incident: IncidentView; events: IncidentEvent[] }>(`/lgpd/incidents/${params.id}`);
  if (!res.ok) notFound();
  const { incident: i, events } = res.data;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title={`Incidente nº ${i.number}`} subtitle={i.title} back="/lgpd/incidentes" />
      {i.deadlineOverdue && <p role="alert" className="rounded-lg border border-danger/40 p-3 text-sm text-danger"><span aria-hidden="true">⚠ </span>O prazo de 3 dias úteis para comunicar a ANPD venceu em {formatDateTimeBR(i.deadlineAt!)}. Comunique agora e informe o motivo do atraso.</p>}
      <section aria-labelledby="resumo" className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4 text-sm">
        <h2 id="resumo" className="text-lg font-semibold">{INCIDENT_STATUS_LABELS[i.status]}{i.riskLevel ? ` · risco ${RISK_LABELS[i.riskLevel].toLowerCase()}` : ''}</h2>
        <p>{i.description}</p>
        <p><strong>Ciência:</strong> {formatDateTimeBR(i.awareAt)}{i.occurredAt ? ` · ocorreu em ${formatDateTimeBR(i.occurredAt)}` : ''}</p>
        <p><strong>Natureza:</strong> {i.nature.map((n) => INCIDENT_NATURE_LABELS[n]).join('; ')}</p>
        <p><strong>Dados:</strong> {i.dataCategories.map((n) => INCIDENT_DATA_LABELS[n]).join(', ')}</p>
        <p><strong>Afetados:</strong> {i.subjects.map((n) => INCIDENT_SUBJECT_LABELS[n]).join(', ')} · {i.affectedCount ?? 'quantidade não determinada'}</p>
        <p><strong>Contenção:</strong> {i.containment}</p>
        {i.justification && <p><strong>Avaliação:</strong> {i.justification}</p>}
        {i.relevantRisk && <p><strong>Prazo ANPD:</strong> {i.anpdReportedAt ? `comunicado em ${formatDateTimeBR(i.anpdReportedAt)}, protocolo ${i.anpdProtocol}` : `até ${formatDateTimeBR(i.deadlineAt!)}`}</p>}
        {i.subjectsNotifiedAt && <p><strong>Titulares avisados:</strong> {formatDateTimeBR(i.subjectsNotifiedAt)} — {i.subjectsNotifiedVia}</p>}
        {i.closedAt && <p><strong>Encerrado:</strong> {formatDateTimeBR(i.closedAt)} — {i.closureReason}</p>}
      </section>
      {i.status !== 'open' && i.relevantRisk && <ReportButton id={i.id} number={i.number} />}
      <IncidentActions incident={i} />
      <section aria-labelledby="linha" className="space-y-2">
        <h2 id="linha" className="text-lg font-semibold">Linha do tempo</h2>
        <ol className="space-y-2 text-sm">
          {events.map((e) => (
            <li key={e.id} className="rounded-lg border border-ink-muted/15 p-3">
              <p className="text-ink-muted">{formatDateTimeBR(e.createdAt)}{e.actorName ? ` · ${e.actorName}` : ''}</p>
              <p>{e.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
