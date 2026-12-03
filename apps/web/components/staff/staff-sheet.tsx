'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  EMPLOYMENT_TYPE_LABELS,
  STAFF_DOCUMENT_KINDS,
  STAFF_DOCUMENT_LABELS,
  STAFF_FUNCTION_LABELS,
  STAFF_SCOPE_LABELS,
  describeWindow,
  staffDocumentInputSchema,
  staffReasonSchema,
  type ServiceCompanyView,
  type StaffDetail,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { AccessBadge, DocumentBadge, formatDate } from './badges';
import { StaffForm } from './staff-form';

type Action = 'suspend' | 'end' | 'document' | 'endDocument';

/** Ficha do colaborador: dados, janelas, documentos e ações (suspender, reativar, encerrar). */
export function StaffSheet({ staff, companies, canWrite, created }: { staff: StaffDetail; companies: ServiceCompanyView[]; canWrite: boolean; created: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(created ? 'Colaborador cadastrado' : null);
  const [busy, setBusy] = useState(false);
  const live = staff.status !== 'ended';

  const open = (a: Action, id?: string) => (setErrors({}), setBanner(null), setDocId(id ?? null), setAction(a));

  async function call(method: 'POST', path: string, body: unknown, ok: string) {
    setBusy(true);
    const r = await bff(method, path, body);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      setBanner(r.error.message);
      return false;
    }
    setAction(null);
    setNotice(ok);
    router.refresh();
    return true;
  }

  async function onReason(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(staffReasonSchema, { reason: new FormData(e.currentTarget).get('reason') });
    if (!v.ok) return setErrors(v.errors);
    if (action === 'suspend') await call('POST', `staff/${staff.id}/suspend`, v.data, 'Acesso suspenso. Vale a partir de agora.');
    if (action === 'end') await call('POST', `staff/${staff.id}/end`, v.data, 'Vínculo encerrado. O histórico fica guardado.');
    if (action === 'endDocument') await call('POST', `staff-documents/${docId}/end`, v.data, 'Documento retirado');
  }

  async function onDocument(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(staffDocumentInputSchema, { kind: f.get('kind'), description: strOrUndef(f.get('description')), expiresAt: strOrUndef(f.get('expiresAt')) ?? null });
    if (!v.ok) return setErrors(v.errors);
    await call('POST', `staff/${staff.id}/documents`, v.data, 'Documento registrado');
  }

  if (editing) return <StaffForm companies={companies} units={[]} initial={staff} onSaved={() => (setEditing(false), setNotice('Alterações salvas'))} />;

  return (
    <div className="space-y-6">
      {notice && <Alert kind="success">{notice}</Alert>}

      <section className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4" aria-labelledby="dados">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id="dados" className="text-lg font-semibold">
            {staff.person.fullName}
          </h2>
          <AccessBadge state={staff.accessState} />
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {(
            [
              ['Escopo', STAFF_SCOPE_LABELS[staff.scope]],
              ['Função', [STAFF_FUNCTION_LABELS[staff.function], staff.jobTitle].filter(Boolean).join(' · ')],
              ['Contratação', EMPLOYMENT_TYPE_LABELS[staff.employmentType]],
              ['Empresa', staff.companyName],
              ['Unidade', staff.unitLabel],
              ['CPF', staff.person.cpfMasked],
              ['Telefone', staff.person.phone],
              ['Validade', `${formatDate(staff.validFrom)}${staff.validTo ? ` a ${formatDate(staff.validTo)}` : ' em diante'}`],
            ] as const
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-muted">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
        {staff.suspendReason && staff.status === 'suspended' && <p className="text-sm text-danger">Suspenso: {staff.suspendReason}</p>}
        {staff.endReason && <p className="text-sm text-ink-muted">Encerrado: {staff.endReason}</p>}
        {canWrite && live && (
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" className={buttonSecondary} onClick={() => setEditing(true)}>
              Editar vínculo
            </button>
            {staff.status === 'active' ? (
              <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => open('suspend')}>
                Suspender acesso agora
              </button>
            ) : (
              <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void call('POST', `staff/${staff.id}/reactivate`, {}, 'Acesso reativado')}>
                Reativar acesso
              </button>
            )}
            <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => open('end')}>
              Encerrar vínculo
            </button>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-xl border border-ink-muted/20 bg-surface p-4" aria-labelledby="janelas">
        <h2 id="janelas" className="text-lg font-semibold">
          Janelas de acesso
        </h2>
        <ul className="list-inside list-disc text-sm">
          {staff.accessWindows.map((w, i) => (
            <li key={i}>{describeWindow(w)}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4" aria-labelledby="docs">
        <div className="flex items-center justify-between gap-2">
          <h2 id="docs" className="text-lg font-semibold">
            Documentos
          </h2>
          {canWrite && live && (
            <button type="button" className={buttonSecondary} onClick={() => open('document')}>
              Registrar documento
            </button>
          )}
        </div>
        {staff.documents.length === 0 ? (
          <p className="text-sm text-ink-muted">Nenhum documento registrado. ASO e NR-35 avisam 30 dias antes de vencer.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/20">
            {staff.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  {STAFF_DOCUMENT_LABELS[d.kind]}
                  {d.description && <span className="block text-ink-muted">{d.description}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <DocumentBadge state={d.state} expiresAt={d.expiresAt} />
                  {canWrite && live && (
                    <button type="button" className="min-h-11 px-2 text-sm underline" onClick={() => open('endDocument', d.id)} aria-label={`Retirar ${STAFF_DOCUMENT_LABELS[d.kind]}`}>
                      Retirar
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={action === 'suspend' || action === 'end' || action === 'endDocument'}
        title={action === 'suspend' ? 'Suspender acesso' : action === 'end' ? 'Encerrar vínculo' : 'Retirar documento'}
        onClose={() => setAction(null)}
      >
        <form onSubmit={onReason} noValidate className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          <p className="text-sm">
            {action === 'suspend'
              ? 'A entrada fica bloqueada a partir de agora, até alguém reativar.'
              : action === 'end'
                ? 'O vínculo é encerrado com data e motivo. Nada é apagado, e a pessoa continua no cadastro.'
                : 'O documento sai da lista de vigentes e fica no histórico.'}
          </p>
          <div>
            <label htmlFor="motivo" className="mb-1 block text-sm font-medium">
              Motivo
            </label>
            <textarea id="motivo" name="reason" rows={3} className={`${inputClass} h-auto py-2 ${errors.reason ? 'border-danger' : 'border-ink-muted/30'}`} aria-invalid={Boolean(errors.reason)} />
            {errors.reason && <p className="mt-1 text-sm text-danger">{errors.reason}</p>}
          </div>
          <button type="submit" className={`${buttonPrimary} w-full ${action === 'endDocument' ? '' : 'bg-danger hover:bg-danger/90'}`} disabled={busy}>
            Confirmar
          </button>
        </form>
      </Dialog>

      <Dialog open={action === 'document'} title="Registrar documento" onClose={() => setAction(null)}>
        <form onSubmit={onDocument} noValidate className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          <SelectField name="kind" label="Tipo" defaultValue="aso" error={errors.kind}>
            {STAFF_DOCUMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {STAFF_DOCUMENT_LABELS[k]}
              </option>
            ))}
          </SelectField>
          <Field name="description" label="Observação (opcional)" error={errors.description} />
          <Field name="expiresAt" type="date" label="Validade (opcional)" error={errors.expiresAt} hint="O anexo do arquivo chega com o armazenamento de documentos." />
          <button type="submit" className={`${buttonPrimary} w-full`} disabled={busy}>
            Registrar
          </button>
        </form>
      </Dialog>
    </div>
  );
}
