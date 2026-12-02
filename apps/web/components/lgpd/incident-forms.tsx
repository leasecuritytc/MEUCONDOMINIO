'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  INCIDENT_DATA_CATEGORIES, INCIDENT_DATA_LABELS, INCIDENT_NATURES, INCIDENT_NATURE_LABELS, INCIDENT_SUBJECTS, INCIDENT_SUBJECT_LABELS, RISK_LABELS, RISK_LEVELS,
  incidentAnpdSchema, incidentAssessSchema, incidentCloseSchema, incidentInputSchema, incidentNoteSchema, incidentSubjectsSchema, type IncidentView,
} from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { intOrUndef, strOrUndef, validate, type FieldErrors } from '@/lib/form';

/** datetime-local (horário de Brasília digitado) → ISO com fuso. */
const toIso = (v: FormDataEntryValue | null) => (v && String(v) ? new Date(String(v) + ':00-03:00').toISOString() : undefined);
const nowLocal = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 16);

function Group({ legend, error, children }: { legend: string; error?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      {children}
      {error && <p className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}

export function IncidentForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(incidentInputSchema, {
      title: f.get('title'), description: f.get('description'), occurredAt: toIso(f.get('occurredAt')) ?? null, awareAt: toIso(f.get('awareAt')),
      nature: f.getAll('nature'), dataCategories: f.getAll('dataCategories'), subjects: f.getAll('subjects'),
      affectedCount: intOrUndef(f.get('affectedCount')) ?? null, cause: strOrUndef(f.get('cause')) ?? null, consequences: strOrUndef(f.get('consequences')) ?? null, containment: f.get('containment'),
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    const r = await bff<{ id: string }>('POST', 'lgpd/incidents', v.data);
    if (!r.ok) return setErr(r.error.message);
    router.push(`/lgpd/incidentes/${r.data.id}`);
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 className="text-lg font-semibold">Registrar incidente</h2>
      <p className="text-sm text-ink-muted">Registre assim que souber. O prazo de comunicação à ANPD (3 dias úteis) conta da data em que você tomou ciência.</p>
      {err && <Alert kind="error">{err}</Alert>}
      <Field name="title" label="Resumo" error={errors.title} />
      <Field name="description" label="O que aconteceu" error={errors.description} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="awareAt" type="datetime-local" label="Quando o condomínio tomou ciência" defaultValue={nowLocal()} max={nowLocal()} error={errors.awareAt} />
        <Field name="occurredAt" type="datetime-local" label="Quando ocorreu (se souber)" error={errors.occurredAt} />
      </div>
      <Group legend="Natureza" error={errors.nature}>{INCIDENT_NATURES.map((n) => <Checkbox key={n} name="nature" value={n} label={INCIDENT_NATURE_LABELS[n]} />)}</Group>
      <Group legend="Dados afetados" error={errors.dataCategories}>{INCIDENT_DATA_CATEGORIES.map((n) => <Checkbox key={n} name="dataCategories" value={n} label={INCIDENT_DATA_LABELS[n]} />)}</Group>
      <Group legend="Quem foi afetado" error={errors.subjects}>{INCIDENT_SUBJECTS.map((n) => <Checkbox key={n} name="subjects" value={n} label={INCIDENT_SUBJECT_LABELS[n]} />)}</Group>
      <Field name="affectedCount" type="number" inputMode="numeric" min={0} label="Quantas pessoas (estimativa; deixe vazio se não sabe)" error={errors.affectedCount} />
      <Field name="cause" label="Causa provável (opcional)" error={errors.cause} />
      <Field name="consequences" label="Consequências possíveis aos titulares (opcional)" error={errors.consequences} />
      <Field name="containment" label="O que já foi feito para conter" error={errors.containment} />
      <button className={buttonPrimary}>Registrar incidente</button>
    </form>
  );
}

export function IncidentActions({ incident }: { incident: IncidentView }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [err, setErr] = useState<string | null>(null);
  const [relevant, setRelevant] = useState(incident.relevantRisk ?? incident.suggestion.relevant);
  const closed = incident.status === 'closed';
  async function post(path: string, body: unknown) {
    const r = await bff('POST', `lgpd/incidents/${incident.id}/${path}`, body);
    if (!r.ok) return setErr(r.error.message);
    setErr(null);
    router.refresh();
  }
  const run = (schema: Parameters<typeof validate>[0], path: string, read: (f: FormData) => unknown) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = validate(schema, read(new FormData(form)));
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    await post(path, v.data);
    form.reset();
  };
  if (closed) return null;
  const card = 'space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4';
  return (
    <div className="space-y-4">
      {err && <Alert kind="error">{err}</Alert>}
      {(incident.status === 'open' || incident.status === 'assessed') && (
        <form noValidate className={card} onSubmit={run(incidentAssessSchema, 'assess', (f) => ({ riskLevel: f.get('riskLevel'), relevantRisk: f.get('relevantRisk') === 'sim', justification: f.get('justification'), dpoName: strOrUndef(f.get('dpoName')) ?? null, dpoContact: strOrUndef(f.get('dpoContact')) ?? null }))}>
          <h2 className="text-lg font-semibold">{incident.status === 'open' ? 'Avaliar o risco' : 'Reavaliar o risco'}</h2>
          <p className="text-sm text-ink-muted">Sugestão do sistema: risco {RISK_LABELS[incident.suggestion.level].toLowerCase()}, {incident.suggestion.relevant ? 'provavelmente relevante' : 'provavelmente não relevante'}. {incident.suggestion.reasons.join('; ')}. A decisão é sua, com o encarregado.</p>
          <SelectField name="riskLevel" label="Nível de risco" defaultValue={incident.riskLevel ?? incident.suggestion.level} error={errors.riskLevel}>{RISK_LEVELS.map((r) => <option key={r} value={r}>{RISK_LABELS[r]}</option>)}</SelectField>
          <SelectField name="relevantRisk" label="Há risco ou dano relevante aos titulares?" value={relevant ? 'sim' : 'nao'} onChange={(e) => setRelevant(e.target.value === 'sim')} error={errors.relevantRisk}>
            <option value="sim">Sim: comunicar a ANPD e os titulares em 3 dias úteis</option>
            <option value="nao">Não: apenas registrar</option>
          </SelectField>
          <Field name="justification" label="Justificativa" defaultValue={incident.justification ?? ''} error={errors.justification} />
          {relevant && (
            <>
              <Field name="dpoName" label="Encarregado (nome)" defaultValue={incident.dpoName ?? ''} error={errors.dpoName} />
              <Field name="dpoContact" label="Contato do encarregado (e-mail ou telefone)" defaultValue={incident.dpoContact ?? ''} error={errors.dpoContact} />
            </>
          )}
          <button className={buttonPrimary}>Salvar avaliação</button>
        </form>
      )}
      {incident.status === 'assessed' && incident.relevantRisk && (
        <form noValidate className={card} onSubmit={run(incidentAnpdSchema, 'anpd', (f) => ({ protocol: f.get('protocol'), reportedAt: toIso(f.get('reportedAt')), delayReason: strOrUndef(f.get('delayReason')) ?? null }))}>
          <h2 className="text-lg font-semibold">Registrar comunicação à ANPD</h2>
          <p className="text-sm text-ink-muted">Envie pelo formulário oficial da ANPD usando o relatório abaixo e anote aqui o protocolo.</p>
          <Field name="protocol" label="Protocolo da ANPD" error={errors.protocol} />
          <Field name="reportedAt" type="datetime-local" label="Data e hora do envio" defaultValue={nowLocal()} max={nowLocal()} error={errors.reportedAt} />
          <Field name="delayReason" label="Motivo do atraso (só se passou do prazo)" error={errors.delayReason} />
          <button className={buttonPrimary}>Registrar comunicação</button>
        </form>
      )}
      {incident.relevantRisk && !incident.subjectsNotifiedAt && (incident.status === 'assessed' || incident.status === 'reported') && (
        <form noValidate className={card} onSubmit={run(incidentSubjectsSchema, 'subjects', (f) => ({ notifiedAt: toIso(f.get('notifiedAt')), via: f.get('via') }))}>
          <h2 className="text-lg font-semibold">Registrar aviso aos titulares</h2>
          <Field name="notifiedAt" type="datetime-local" label="Data e hora do aviso" defaultValue={nowLocal()} max={nowLocal()} error={errors.notifiedAt} />
          <Field name="via" label="Como foram avisados (ex.: comunicado no mural e e-mail)" error={errors.via} />
          <button className={buttonPrimary}>Registrar aviso</button>
        </form>
      )}
      <form noValidate className={card} onSubmit={run(incidentNoteSchema, 'note', (f) => ({ text: f.get('text') }))}>
        <h2 className="text-lg font-semibold">Anotar na linha do tempo</h2>
        <Field name="text" label="O que foi feito ou descoberto" error={errors.text} />
        <button className={buttonSecondary}>Anotar</button>
      </form>
      {incident.status !== 'open' && (
        <form noValidate className={card} onSubmit={run(incidentCloseSchema, 'close', (f) => ({ reason: f.get('reason') }))}>
          <h2 className="text-lg font-semibold">Encerrar incidente</h2>
          <p className="text-sm text-ink-muted">Nada é apagado: o incidente fica guardado com a data e o motivo. {incident.relevantRisk ? 'Exige a comunicação à ANPD e o aviso aos titulares.' : ''}</p>
          <Field name="reason" label="Motivo do encerramento" error={errors.reason} />
          <button className={buttonSecondary}>Encerrar</button>
        </form>
      )}
    </div>
  );
}

export function ReportButton({ id, number }: { id: string; number: number }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function load() {
    const r = await bff<{ text: string }>('GET', `lgpd/incidents/${id}/report`);
    if (!r.ok) return setErr(r.error.message);
    setText(r.data.text);
  }
  return (
    <div className="space-y-2">
      <button type="button" className={buttonSecondary} onClick={load}>Gerar relatório para a ANPD</button>
      {err && <Alert kind="error">{err}</Alert>}
      {text && (
        <>
          <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-lg border border-ink-muted/20 bg-surface p-3 text-sm">{text}</pre>
          <a className={buttonSecondary} download={`incidente-${number}.md`} href={`data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`}>Baixar (.md)</a>
        </>
      )}
    </div>
  );
}
