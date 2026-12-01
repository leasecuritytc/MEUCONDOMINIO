'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  STAFF_DOCUMENT_LABELS,
  STAFF_FUNCTION_LABELS,
  STAFF_SCOPES,
  STAFF_SCOPE_LABELS,
  endCompanySchema,
  formatCNPJ,
  serviceCompanyInputSchema,
  type ServiceCompanyView,
  type StaffListItem,
  type StaffScope,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { AccessBadge, DocumentBadge, formatDate } from './badges';

type Tab = StaffScope | 'companies';
const TABS: Tab[] = [...STAFF_SCOPES, 'companies'];
const TAB_LABEL = (t: Tab) => (t === 'companies' ? 'Empresas terceirizadas' : STAFF_SCOPE_LABELS[t]);

/** Colaboradores por abas (equipe, unidades, eventuais) e empresas terceirizadas. */
export function StaffBrowser({ staff, companies, canWrite }: { staff: StaffListItem[]; companies: ServiceCompanyView[]; canWrite: boolean }) {
  const [tab, setTab] = useState<Tab>('tenant_staff');
  const [q, setQ] = useState('');

  function onKey(e: KeyboardEvent, i: number) {
    const next = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : null;
    if (next === null) return;
    e.preventDefault();
    setTab(TABS[next]!);
    document.getElementById(`aba-${TABS[next]}`)?.focus();
  }

  const list = staff.filter((s) => s.scope === tab && (!q || `${s.fullName} ${s.companyName ?? ''} ${s.unitLabel ?? ''}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Tipos de colaborador" className="-mx-4 flex gap-1 overflow-x-auto px-4">
        {TABS.map((t, i) => (
          <button
            key={t}
            id={`aba-${t}`}
            role="tab"
            type="button"
            aria-selected={tab === t}
            aria-controls={`painel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            onKeyDown={(e) => onKey(e, i)}
            className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${tab === t ? 'bg-primary text-white' : 'text-ink hover:bg-surface-muted'}`}
          >
            {TAB_LABEL(t)} ({t === 'companies' ? companies.filter((c) => c.active).length : staff.filter((s) => s.scope === t && s.accessState !== 'ended').length})
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`painel-${tab}`} aria-labelledby={`aba-${tab}`} className="space-y-4">
        {tab === 'companies' ? (
          <Companies companies={companies} canWrite={canWrite} />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, empresa ou unidade" className="min-w-0 flex-1" />
              {canWrite && (
                <Link href={`/colaboradores/novo?escopo=${tab}`} className={buttonPrimary}>
                  Cadastrar colaborador
                </Link>
              )}
            </div>
            {list.length === 0 ? (
              <div className="rounded-xl border border-dashed border-ink-muted/30 p-6 text-center text-sm text-ink-muted">
                {q ? 'Ninguém encontrado com essa busca.' : `Nenhum colaborador em “${TAB_LABEL(tab)}”.`}
              </div>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {list.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/colaboradores/${s.id}`}
                      className="block min-h-11 space-y-1 rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{s.fullName}</span>
                        <AccessBadge state={s.accessState} />
                      </div>
                      <p className="text-sm text-ink-muted">
                        {[STAFF_FUNCTION_LABELS[s.function], s.companyName, s.unitLabel && `Unidade ${s.unitLabel}`].filter(Boolean).join(' · ')}
                      </p>
                      {s.nextDocument && (
                        <p className="text-sm">
                          {STAFF_DOCUMENT_LABELS[s.nextDocument.kind].split(' (')[0]}: <DocumentBadge state={s.nextDocument.state} expiresAt={s.nextDocument.expiresAt} />
                        </p>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Companies({ companies, canWrite }: { companies: ServiceCompanyView[]; canWrite: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<ServiceCompanyView | 'new' | null>(null);
  const [ending, setEnding] = useState<ServiceCompanyView | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(serviceCompanyInputSchema, {
      legalName: f.get('legalName'),
      cnpj: f.get('cnpj'),
      serviceType: f.get('serviceType'),
      contractStart: f.get('contractStart'),
      contractEnd: strOrUndef(f.get('contractEnd')) ?? null,
      contactName: strOrUndef(f.get('contactName')),
      contactPhone: strOrUndef(f.get('contactPhone')),
    });
    if (!v.ok) return setErrors(v.errors);
    setSaving(true);
    const r = editing === 'new' ? await bff('POST', 'service-companies', v.data) : await bff('PATCH', `service-companies/${(editing as ServiceCompanyView).id}`, v.data);
    setSaving(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      return setBanner(r.error.message);
    }
    setEditing(null);
    setNotice(editing === 'new' ? 'Empresa cadastrada' : 'Empresa atualizada');
    router.refresh();
  }

  async function onEnd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(endCompanySchema, { reason: f.get('reason'), endsOn: strOrUndef(f.get('endsOn')) });
    if (!v.ok) return setErrors(v.errors);
    setSaving(true);
    const r = await bff<{ endedStaff: number }>('POST', `service-companies/${ending!.id}/end`, v.data);
    setSaving(false);
    if (!r.ok) return setBanner(r.error.message);
    setEnding(null);
    setNotice(`Contrato encerrado. ${r.data.endedStaff} acesso(s) de colaboradores da empresa foram encerrados.`);
    router.refresh();
  }

  const open = (c: ServiceCompanyView | 'new') => (setErrors({}), setBanner(null), setEditing(c));
  const current = editing && editing !== 'new' ? editing : null;

  return (
    <div className="space-y-4">
      {notice && <Alert kind="success">{notice}</Alert>}
      {canWrite && (
        <button type="button" className={buttonPrimary} onClick={() => open('new')}>
          Cadastrar empresa terceirizada
        </button>
      )}
      {companies.length === 0 ? (
        <div className="rounded-xl border border-dashed border-ink-muted/30 p-6 text-center text-sm text-ink-muted">Nenhuma empresa terceirizada cadastrada.</div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {companies.map((c) => (
            <li key={c.id} className={`space-y-1 rounded-xl border border-ink-muted/20 bg-surface p-4 ${c.active ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium">{c.legalName}</span>
                <span className={`rounded border px-2 py-0.5 text-xs font-medium ${c.active ? 'border-success/40 text-success' : 'border-ink-muted/30 text-ink-muted'}`}>{c.active ? 'Ativa' : 'Encerrada'}</span>
              </div>
              <p className="text-sm text-ink-muted">
                {c.serviceType} · CNPJ {formatCNPJ(c.cnpj)}
              </p>
              <p className="text-sm">
                Contrato desde {formatDate(c.contractStart)}
                {c.contractEnd ? ` até ${formatDate(c.contractEnd)}` : ''} · {c.activeStaff} colaborador(es) ativo(s)
              </p>
              {!c.active && c.endReason && <p className="text-sm text-ink-muted">Motivo: {c.endReason}</p>}
              {canWrite && c.active && (
                <div className="flex gap-2 pt-2">
                  <button type="button" className={buttonSecondary} onClick={() => open(c)}>
                    Editar
                  </button>
                  <button type="button" className={`${buttonSecondary} text-danger`} onClick={() => (setErrors({}), setBanner(null), setEnding(c))}>
                    Encerrar contrato
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} title={current ? 'Editar empresa' : 'Nova empresa terceirizada'} onClose={() => setEditing(null)}>
        <form onSubmit={onSave} noValidate className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          <Field name="legalName" label="Razão social" defaultValue={current?.legalName} error={errors.legalName} />
          <Field name="cnpj" label="CNPJ" inputMode="numeric" defaultValue={current ? formatCNPJ(current.cnpj) : ''} error={errors.cnpj} />
          <Field name="serviceType" label="Serviço prestado" placeholder="Portaria, limpeza, jardinagem…" defaultValue={current?.serviceType} error={errors.serviceType} />
          <div className="grid grid-cols-2 gap-3">
            <Field name="contractStart" type="date" label="Início do contrato" defaultValue={current?.contractStart ?? ''} error={errors.contractStart} />
            <Field name="contractEnd" type="date" label="Fim (opcional)" defaultValue={current?.contractEnd ?? ''} error={errors.contractEnd} />
          </div>
          <Field name="contactName" label="Contato (opcional)" defaultValue={current?.contactName ?? ''} error={errors.contactName} />
          <Field name="contactPhone" label="Telefone do contato (opcional)" inputMode="tel" defaultValue={current?.contactPhone ?? ''} error={errors.contactPhone} />
          <button type="submit" className={`${buttonPrimary} w-full`} disabled={saving}>
            Salvar
          </button>
        </form>
      </Dialog>

      <Dialog open={ending !== null} title="Encerrar contrato da empresa" onClose={() => setEnding(null)}>
        <form onSubmit={onEnd} noValidate className="space-y-4">
          {banner && <Alert kind="error">{banner}</Alert>}
          <Alert kind="info">
            Os acessos dos {ending?.activeStaff ?? 0} colaborador(es) de {ending?.legalName} serão encerrados junto, na hora. O histórico fica guardado.
          </Alert>
          <div>
            <label htmlFor="motivo-empresa" className="mb-1 block text-sm font-medium">
              Motivo
            </label>
            <textarea id="motivo-empresa" name="reason" rows={3} className={`${inputClass} h-auto py-2 ${errors.reason ? 'border-danger' : 'border-ink-muted/30'}`} aria-invalid={Boolean(errors.reason)} />
            {errors.reason && <p className="mt-1 text-sm text-danger">{errors.reason}</p>}
          </div>
          <Field name="endsOn" type="date" label="Data de término (opcional, padrão hoje)" />
          <button type="submit" className={`${buttonPrimary} w-full bg-danger hover:bg-danger/90`} disabled={saving}>
            Encerrar contrato e acessos
          </button>
        </form>
      </Dialog>
    </div>
  );
}
