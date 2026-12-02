'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  DOCUMENT_KINDS,
  DOCUMENT_KIND_LABELS,
  INTERVAL_LABELS,
  INTERVAL_UNITS,
  PLAN_TEMPLATES,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABELS,
  WO_ORIGIN_LABELS,
  assetInputSchema,
  documentInputSchema,
  maintenanceSettingsSchema,
  planInputSchema,
  supplierInputSchema,
  workOrderInputSchema,
  type MaintenanceSettings,
} from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';
import { parseReais } from '@/lib/money';

type Option = { id: string; name: string };

/** Casca comum: valida com o schema compartilhado, envia ao BFF e atualiza a tela. */
function useForm<T>(schema: Parameters<typeof validate>[0], path: string, build: (f: FormData) => unknown, after?: (data: T) => void) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = validate(schema, build(new FormData(form)));
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<T>('POST', path, v.data);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      return setBanner({ kind: 'error', text: r.error.message });
    }
    setBanner({ kind: 'success', text: 'Salvo.' });
    form.reset();
    if (after) after(r.data);
    else router.refresh();
  }
  return { errors, banner, busy, onSubmit };
}

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-xl border border-ink-muted/20 bg-surface p-4">
    <h2 className="mb-3 text-lg font-semibold">{title}</h2>
    {children}
  </section>
);
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const opt = (f: FormData, k: string) => text(f, k) || null;

export function AssetForm({ suppliers }: { suppliers: Option[] }) {
  const { errors, banner, busy, onSubmit } = useForm(assetInputSchema, 'maintenance/assets', (f) => ({
    name: text(f, 'name'), category: text(f, 'category'), location: opt(f, 'location'), publicVisible: f.get('publicVisible') === 'on', defaultSupplierId: opt(f, 'supplier'), notes: null,
  }));
  return (
    <Card title="Novo ativo">
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <Field name="name" label="Nome" placeholder="Elevador Bloco A" error={errors.name} />
        <SelectField name="category" label="Categoria" error={errors.category}>
          {ASSET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {ASSET_CATEGORY_LABELS[c]}
            </option>
          ))}
        </SelectField>
        <Field name="location" label="Onde fica" error={errors.location} />
        <SelectField name="supplier" label="Fornecedor padrão (opcional)">
          <option value="">Nenhum</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <div className="sm:col-span-2">
          <Checkbox name="publicVisible" label="Área comum: o morador vê as manutenções programadas deste ativo" />
        </div>
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Cadastrar ativo
          </button>
        </div>
      </form>
    </Card>
  );
}

export function PlanForm({ assets, suppliers, defaultDue }: { assets: Option[]; suppliers: Option[]; defaultDue: string }) {
  const [tpl, setTpl] = useState('');
  const t = PLAN_TEMPLATES.find((x) => x.title === tpl);
  const { errors, banner, busy, onSubmit } = useForm(planInputSchema, 'maintenance/plans', (f) => ({
    assetId: text(f, 'asset'), title: text(f, 'title'), intervalUnit: text(f, 'unit'), intervalCount: Number(text(f, 'count')), leadDays: Number(text(f, 'lead') || 15), nextDue: text(f, 'due'), supplierId: opt(f, 'supplier'),
    checklist: text(f, 'checklist').split('\n').map((l) => l.trim()).filter(Boolean),
  }));
  return (
    <Card title="Novo plano preventivo">
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <p className="mb-3 text-sm text-ink-muted">Os modelos são sugestões de periodicidade. Confirme com o responsável técnico e com a legislação local.</p>
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2" key={tpl}>
        <SelectField label="Modelo (opcional)" value={tpl} onChange={(e) => setTpl(e.target.value)}>
          <option value="">Em branco</option>
          {PLAN_TEMPLATES.map((p) => (
            <option key={p.title} value={p.title}>
              {p.title}
            </option>
          ))}
        </SelectField>
        <SelectField name="asset" label="Ativo" error={errors.assetId}>
          <option value="">Escolha…</option>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <Field name="title" label="Título" defaultValue={t?.title ?? ''} error={errors.title} />
        <SelectField name="supplier" label="Fornecedor (opcional)">
          <option value="">O padrão do ativo</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <Field name="count" type="number" inputMode="numeric" min={1} max={60} label="A cada" defaultValue={t?.count ?? 1} error={errors.intervalCount} />
        <SelectField name="unit" label="Unidade" defaultValue={t?.unit ?? 'month'}>
          {INTERVAL_UNITS.map((u) => (
            <option key={u} value={u}>
              {INTERVAL_LABELS[u][1]}
            </option>
          ))}
        </SelectField>
        <Field name="due" type="date" label="Próximo vencimento" defaultValue={defaultDue} error={errors.nextDue} />
        <Field name="lead" type="number" inputMode="numeric" min={0} max={120} label="Gerar a OS quantos dias antes" defaultValue={15} error={errors.leadDays} />
        <div className="sm:col-span-2">
          <label htmlFor="checklist" className="mb-1 block text-sm font-medium">
            Checklist (um item por linha)
          </label>
          <textarea id="checklist" name="checklist" rows={4} defaultValue={t?.checklist.join('\n') ?? ''} className="block w-full rounded-lg border border-ink-muted/30 bg-surface p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
        </div>
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Criar plano
          </button>
        </div>
      </form>
    </Card>
  );
}

export function SupplierForm() {
  const { errors, banner, busy, onSubmit } = useForm(supplierInputSchema, 'maintenance/suppliers', (f) => ({
    kind: text(f, 'kind'), name: text(f, 'name'), document: text(f, 'document'), specialties: text(f, 'specialties').split(',').map((s) => s.trim()).filter(Boolean), email: text(f, 'email'), phone: opt(f, 'phone'), notes: null,
  }));
  return (
    <Card title="Novo fornecedor">
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <SelectField name="kind" label="Tipo">
          <option value="company">Empresa (CNPJ)</option>
          <option value="individual">Autônomo (CPF)</option>
        </SelectField>
        <Field name="name" label="Nome" error={errors.name} />
        <Field name="document" label="CNPJ ou CPF" inputMode="numeric" error={errors.document} />
        <Field name="specialties" label="Especialidades (separe por vírgula)" error={errors.specialties} />
        <Field name="email" type="email" label="E-mail" error={errors.email} />
        <Field name="phone" type="tel" label="Telefone" error={errors.phone} />
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Cadastrar fornecedor
          </button>
        </div>
      </form>
    </Card>
  );
}

export function DocumentForm({ assets, suppliers }: { assets: Option[]; suppliers: Option[] }) {
  const { errors, banner, busy, onSubmit } = useForm(documentInputSchema, 'maintenance/documents', (f) => ({
    kind: text(f, 'kind'), title: text(f, 'title'), assetId: opt(f, 'asset'), supplierId: opt(f, 'supplier'), issuedAt: text(f, 'issuedAt'), expiresAt: text(f, 'expiresAt'), notes: null,
  }));
  return (
    <Card title="Novo documento">
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <SelectField name="kind" label="Tipo">
          {DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {DOCUMENT_KIND_LABELS[k]}
            </option>
          ))}
        </SelectField>
        <Field name="title" label="Título" error={errors.title} />
        <SelectField name="asset" label="Ativo (opcional)">
          <option value="">—</option>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField name="supplier" label="Fornecedor (opcional)" >
          <option value="">—</option>
          {suppliers.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <Field name="issuedAt" type="date" label="Emitido em" error={errors.issuedAt} />
        <Field name="expiresAt" type="date" label="Vale até" error={errors.expiresAt} />
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Cadastrar documento
          </button>
        </div>
      </form>
    </Card>
  );
}

const reais = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2).replace('.', ','));

export function SettingsForm({ settings }: { settings: MaintenanceSettings }) {
  const { errors, banner, busy, onSubmit } = useForm(maintenanceSettingsSchema, 'maintenance/settings', (f) => ({
    quoteThresholdCents: parseReais(text(f, 'quote')), minQuotes: Number(text(f, 'min')), councilThresholdCents: parseReais(text(f, 'council')), assemblyCeilingCents: text(f, 'assembly') ? parseReais(text(f, 'assembly')) : null,
  }));
  return (
    <Card title="Limites de aprovação">
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <Field name="quote" label="Exigir cotações acima de (R$)" defaultValue={reais(settings.quoteThresholdCents)} error={errors.quoteThresholdCents} />
        <Field name="min" type="number" inputMode="numeric" min={1} max={10} label="Mínimo de cotações" defaultValue={settings.minQuotes} error={errors.minQuotes} />
        <Field name="council" label="Exigir o conselho acima de (R$)" defaultValue={reais(settings.councilThresholdCents)} error={errors.councilThresholdCents} />
        <Field name="assembly" label="Teto da convenção: exigir assembleia acima de (R$)" defaultValue={reais(settings.assemblyCeilingCents)} hint="Deixe em branco se a convenção não tem teto." error={errors.assemblyCeilingCents} />
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Salvar limites
          </button>
        </div>
      </form>
    </Card>
  );
}

export function WorkOrderForm({ assets, suppliers, ticketId, ticketTitle }: { assets: Option[]; suppliers: Option[]; ticketId?: string; ticketTitle?: string }) {
  const router = useRouter();
  const { errors, banner, busy, onSubmit } = useForm<{ id: string; inWarranty: boolean }>(
    workOrderInputSchema,
    'maintenance/work-orders',
    (f) => ({
      origin: text(f, 'origin'), title: text(f, 'title'), description: opt(f, 'description'), priority: text(f, 'priority'), assetId: opt(f, 'asset'), ticketId: ticketId ?? null, supplierId: opt(f, 'supplier'),
      estimatedCents: text(f, 'estimate') ? parseReais(text(f, 'estimate')) : null, publicNotice: f.get('publicNotice') === 'on',
    }),
    (d) => router.push(`/manutencao/ordens/${d.id}${d.inWarranty ? '?garantia=1' : ''}`),
  );
  return (
    <Card title={ticketId ? 'Nova OS a partir do chamado' : 'Nova ordem de serviço'}>
      {banner && <Alert kind={banner.kind}>{banner.text}</Alert>}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2">
        <SelectField name="origin" label="Tipo" error={errors.origin}>
          {(['corrective', 'improvement'] as const).map((o) => (
            <option key={o} value={o}>
              {WO_ORIGIN_LABELS[o]}
            </option>
          ))}
        </SelectField>
        <SelectField name="priority" label="Prioridade" defaultValue="medium">
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TICKET_PRIORITY_LABELS[p]}
            </option>
          ))}
        </SelectField>
        <Field className="sm:col-span-2" name="title" label="Título" defaultValue={ticketTitle ?? ''} error={errors.title} />
        <SelectField name="asset" label="Ativo (opcional)">
          <option value="">—</option>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField name="supplier" label="Fornecedor (opcional)">
          <option value="">—</option>
          {suppliers.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <Field name="estimate" label="Valor estimado (R$, opcional)" inputMode="decimal" error={errors.estimatedCents} />
        <div className="sm:col-span-2">
          <label htmlFor="description" className="mb-1 block text-sm font-medium">
            Descrição
          </label>
          <textarea id="description" name="description" rows={4} className="block w-full rounded-lg border border-ink-muted/30 bg-surface p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
        </div>
        <div className="sm:col-span-2">
          <Checkbox name="publicNotice" label="Mostrar aos moradores como manutenção programada" />
        </div>
        <div className="sm:col-span-2">
          <button className={buttonPrimary} disabled={busy}>
            Criar OS
          </button>
        </div>
      </form>
    </Card>
  );
}
