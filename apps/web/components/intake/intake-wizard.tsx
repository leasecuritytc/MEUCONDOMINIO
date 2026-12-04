'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AMENITY_CATALOG,
  AMENITY_GROUPS,
  AMENITY_GROUP_LABELS,
  CONCIERGE_KINDS,
  CONCIERGE_LABELS,
  INFRA_CATALOG,
  INTAKE_FILE_KIND_LABELS,
  INTAKE_GROUP_KINDS,
  INTAKE_GROUP_KIND_LABELS,
  INTAKE_MAX_FILES,
  INTAKE_MAX_FILE_BYTES,
  PROPERTY_KINDS,
  PROPERTY_KIND_LABELS,
  UNIT_KINDS,
  UNIT_KIND_LABELS,
  amenityLabel,
  intakeGroupSchema,
  intakeGroupUnits,
  intakeProgress,
  intakeSubmitRequestSchema,
  intakeTotalUnits,
  propertyIntakeDataSchema,
  type ApiError,
  type IntakeAmenity,
  type IntakeFileKind,
  type IntakeFileView,
  type IntakeGroup,
  type IntakePublicView,
  type PropertyIntakeDraft,
} from '@s3c/contracts';
import { z } from 'zod';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';

type Errors = Record<string, string>;
type SaveState = { kind: 'idle' | 'saving' | 'saved' | 'error'; at?: string };

const STEPS = [
  { key: 'identification', title: 'Identificação', hint: 'Nome, CNPJ e contatos do condomínio' },
  { key: 'address', title: 'Endereço', hint: 'Onde fica o condomínio' },
  { key: 'structure', title: 'Tipo e estrutura', hint: 'Torres, blocos, ruas e unidades' },
  { key: 'amenities', title: 'Áreas comuns', hint: 'Lazer, esporte e infraestrutura' },
  { key: 'files', title: 'Plantas e fotos', hint: 'Planta baixa, croqui e fotos' },
  { key: 'syndic', title: 'Síndico', hint: 'Quem vai administrar no sistema' },
  { key: 'review', title: 'Revisão e envio', hint: 'Confira e envie' },
] as const;

const shape = propertyIntakeDataSchema.shape;
const STEP_SCHEMAS: (z.ZodType | null)[] = [
  z.object({ identification: shape.identification }),
  z.object({ address: shape.address }),
  z.object({ profile: shape.profile, groups: z.array(intakeGroupSchema).min(1, 'Descreva pelo menos um bloco, torre, rua ou o prédio único') }),
  z.object({ amenities: shape.amenities, infrastructure: shape.infrastructure }),
  null,
  z.object({ syndic: shape.syndic }),
  null,
];
/** Etapa onde cada seção é editada (para os links da revisão). */
const SECTION_STEP: Record<string, number> = { identification: 0, address: 1, profile: 2, groups: 2, amenities: 3, infrastructure: 3, syndic: 5 };

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const fmtDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const maskCnpj = (v: string) =>
  v
    .replace(/\D/g, '')
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
const maskCep = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
};
const num = (v: string): number | undefined => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

function collectErrors(schema: z.ZodType, value: unknown): Errors {
  const r = schema.safeParse(value);
  if (r.success) return {};
  const out: Errors = {};
  for (const i of r.error.issues) out[i.path.join('.') || '_'] ??= i.message;
  return out;
}

async function call<T>(token: string, method: 'GET' | 'POST' | 'DELETE', op: string, body?: unknown, extra?: Record<string, string>): Promise<{ ok: true; data: T } | { ok: false; error: ApiError }> {
  try {
    const raw = body instanceof Blob;
    const res = await fetch(`/api/ficha/${op}`, {
      method,
      headers: { 'x-intake-token': token, ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(raw ? { 'content-type': 'application/octet-stream' } : {}), ...extra },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: (res.status === 204 ? null : await res.json()) as T };
    return { ok: false, error: ((await res.json().catch(() => null)) as ApiError | null) ?? { code: 'VALIDATION', message: 'Não foi possível concluir. Tente de novo.' } };
  } catch {
    return { ok: false, error: { code: 'VALIDATION', message: 'Sem conexão. Confira a internet e tente de novo.' } };
  }
}

/** Ficha do imóvel em etapas, com rascunho salvo automaticamente e anexos. */
export function IntakeWizard({ token, initial }: { token: string; initial: IntakePublicView }) {
  const [data, setData] = useState<PropertyIntakeDraft>(() => ({ groups: [], amenities: [], infrastructure: [], ...initial.data }));
  const [step, setStep] = useState(() => Math.min(Math.max(initial.currentStep, 0), STEPS.length - 1));
  const [files, setFiles] = useState<IntakeFileView[]>(initial.files);
  const [errors, setErrors] = useState<Errors>({});
  const [save, setSave] = useState<SaveState>(initial.lastSavedAt ? { kind: 'saved', at: initial.lastSavedAt } : { kind: 'idle' });
  const [submitted, setSubmitted] = useState<string | null>(null);
  const dirty = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const update = useCallback((fn: (d: PropertyIntakeDraft) => PropertyIntakeDraft) => {
    dirty.current = true;
    setData((d) => fn(structuredClone(d)));
  }, []);

  const done = useRef(false);
  const persist = useCallback(
    async (nextStep: number) => {
      if (done.current) return;
      setSave({ kind: 'saving' });
      const r = await call<{ lastSavedAt: string }>(token, 'POST', 'draft', { data, step: nextStep });
      if (r.ok) {
        dirty.current = false;
        setSave({ kind: 'saved', at: r.data.lastSavedAt });
      } else {
        setSave({ kind: 'error' });
        if (r.error.code === 'INTAKE_EXPIRED' || r.error.code === 'INTAKE_LOCKED' || r.error.code === 'INTAKE_INVALID') window.location.reload();
      }
    },
    [data, token],
  );

  // Rascunho automático: 2,5 s depois da última alteração.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!dirty.current) return;
    const t = setTimeout(() => void persist(step), 2500);
    return () => clearTimeout(t);
  }, [data, persist, step]);

  // Aviso ao sair com alterações não salvas.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, []);

  const goto = (n: number) => {
    setErrors({});
    setStep(n);
    void persist(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => headingRef.current?.focus(), 50);
  };

  const next = () => {
    const schema = STEP_SCHEMAS[step];
    const errs = schema ? collectErrors(schema, data) : {};
    if (step === 2 && !errs.groups && intakeTotalUnits(data.groups) === 0) errs.groups = 'Nenhuma unidade gerada. Confira andares e números.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      setTimeout(() => document.getElementById('erros-etapa')?.focus(), 0);
      return;
    }
    goto(step + 1);
  };

  const progress = intakeProgress(data, files.length);
  const totalUnits = useMemo(() => intakeTotalUnits(data.groups), [data.groups]);

  if (submitted) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Logo />
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-3xl text-success" aria-hidden>
          ✓
        </div>
        <h1 className="mb-3 text-2xl font-semibold" tabIndex={-1} ref={headingRef}>
          Ficha enviada. Obrigado!
        </h1>
        <p className="text-ink-muted">
          Recebemos os dados do condomínio em {fmtDate(submitted)}. A equipe SECURITY3C vai revisar e, ao aprovar, o síndico recebe o convite para criar o
          acesso ao MEUCONDOMINIO. Depois disso, liberamos o link para os moradores se cadastrarem.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4">
      {/* Cabeçalho com marca e progresso */}
      <header className="sticky top-0 z-20 -mx-4 mb-6 border-b border-ink-muted/10 bg-surface/95 px-4 pb-3 pt-4 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/security3c-selo.png" alt="SECURITY3C" width={34} height={40} className="h-10 w-[34px]" />
            <div>
              <p className="text-xs font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
              <p className="text-sm font-medium">Ficha do imóvel</p>
            </div>
          </div>
          <SaveBadge state={save} onRetry={() => void persist(step)} />
        </div>
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-xs text-ink-muted">
            <span>
              Etapa {step + 1} de {STEPS.length}: {STEPS[step]!.title}
            </span>
            <span>{progress}% preenchido</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-label="Preenchimento da ficha" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-full rounded-full bg-gradient-to-r from-primary to-accent transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <nav aria-label="Etapas da ficha" className="mt-3 hidden sm:block">
          <ol className="flex gap-1">
            {STEPS.map((s, i) => (
              <li key={s.key} className="flex-1">
                <button
                  type="button"
                  onClick={() => (i < step ? goto(i) : undefined)}
                  disabled={i > step}
                  aria-current={i === step ? 'step' : undefined}
                  className={`w-full rounded-md px-1 py-1.5 text-[11px] font-medium leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    i === step ? 'bg-primary text-white' : i < step ? 'bg-primary/10 text-primary hover:bg-primary/20' : 'text-ink-muted'
                  }`}
                >
                  {i < step ? '✓ ' : ''}
                  {s.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      {step === 0 && (
        <div className="mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-primary-hover p-6 text-white shadow-sm">
          <p className="text-sm font-medium text-white/80">{initial.contactName ? `Olá, ${initial.contactName}!` : 'Olá!'}</p>
          <p className="mt-1 text-xl font-semibold">Vamos cadastrar o seu condomínio no MEUCONDOMINIO</p>
          <ul className="mt-3 space-y-1 text-sm text-white/90">
            <li>• Leva cerca de 10 minutos. Tudo é salvo sozinho: pode parar e voltar pelo mesmo link.</li>
            <li>• O link vale até {fmtDate(initial.expiresAt)}.</li>
            <li>• Tenha à mão o CNPJ, a planta ou um croqui e algumas fotos do condomínio.</li>
          </ul>
        </div>
      )}

      {initial.status === 'returned' && initial.reviewNote && (
        <div className="mb-6">
          <Alert kind="info">
            <strong className="block">A SECURITY3C pediu ajustes:</strong>
            <span className="whitespace-pre-line">{initial.reviewNote}</span>
          </Alert>
        </div>
      )}

      <section aria-labelledby="etapa-titulo" className="rounded-2xl bg-surface p-5 shadow-sm sm:p-7">
        <h1 id="etapa-titulo" ref={headingRef} tabIndex={-1} className="text-xl font-semibold focus:outline-none">
          {STEPS[step]!.title}
        </h1>
        <p className="mb-5 text-sm text-ink-muted">{STEPS[step]!.hint}</p>

        {Object.keys(errors).length > 0 && (
          <div id="erros-etapa" tabIndex={-1} className="mb-5 focus:outline-none">
            <Alert kind="error">
              Confira {Object.keys(errors).length === 1 ? 'o campo destacado' : `os ${Object.keys(errors).length} campos destacados`} antes de continuar.
            </Alert>
          </div>
        )}

        {step === 0 && <StepIdentification data={data} update={update} errors={errors} />}
        {step === 1 && <StepAddress data={data} update={update} errors={errors} />}
        {step === 2 && <StepStructure data={data} update={update} errors={errors} totalUnits={totalUnits} />}
        {step === 3 && <StepAmenities data={data} update={update} errors={errors} />}
        {step === 4 && <StepFiles token={token} files={files} setFiles={setFiles} />}
        {step === 5 && <StepSyndic data={data} update={update} errors={errors} />}
        {step === 6 && <StepReview token={token} data={data} files={files} totalUnits={totalUnits} goto={goto} onSubmitted={(at) => { done.current = true; dirty.current = false; setSubmitted(at); }} privacyVersion={initial.privacyVersion} />}
      </section>

      {/* Barra de navegação fixa, alvos de 44 px */}
      {step < 6 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-ink-muted/10 bg-surface/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <button type="button" className={buttonSecondary} onClick={() => goto(step - 1)} disabled={step === 0}>
              Voltar
            </button>
            <button type="button" className={buttonPrimary} onClick={next}>
              {step === 5 ? 'Revisar' : 'Avançar'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/security3c-selo.png" alt="SECURITY3C" width={70} height={81} className="mx-auto mb-6 h-[81px] w-[70px]" />
  );
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  return (
    <p className="text-right text-xs text-ink-muted" role="status" aria-live="polite">
      {state.kind === 'saving' && 'Salvando…'}
      {state.kind === 'saved' && state.at && <>Rascunho salvo às {fmtTime(state.at)}</>}
      {state.kind === 'error' && (
        <button type="button" onClick={onRetry} className="min-h-[44px] font-medium text-danger underline">
          Falha ao salvar. Tentar de novo
        </button>
      )}
    </p>
  );
}

interface StepProps {
  data: PropertyIntakeDraft;
  update: (fn: (d: PropertyIntakeDraft) => PropertyIntakeDraft) => void;
  errors: Errors;
}

// ---------- Etapa 1 ----------
function StepIdentification({ data, update, errors }: StepProps) {
  const v = data.identification ?? {};
  const set = (k: string, val: unknown) => update((d) => ({ ...d, identification: { ...d.identification, [k]: val } }));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field className="sm:col-span-2" label="Nome do condomínio (como está no CNPJ)" value={v.legalName ?? ''} onChange={(e) => set('legalName', e.target.value)} error={errors['identification.legalName']} autoComplete="organization" required />
      <Field label="Nome usado no dia a dia (opcional)" value={v.tradeName ?? ''} onChange={(e) => set('tradeName', e.target.value)} error={errors['identification.tradeName']} hint="Ex.: Residencial Jardins" />
      <Field label="CNPJ" value={v.cnpj ?? ''} onChange={(e) => set('cnpj', maskCnpj(e.target.value))} error={errors['identification.cnpj']} inputMode="numeric" placeholder="00.000.000/0000-00" required />
      <Field label="E-mail do condomínio (opcional)" type="email" value={v.email ?? ''} onChange={(e) => set('email', e.target.value)} error={errors['identification.email']} autoComplete="email" />
      <Field label="Telefone da portaria ou administração (opcional)" value={v.phone ?? ''} onChange={(e) => set('phone', maskPhone(e.target.value))} error={errors['identification.phone']} inputMode="tel" autoComplete="tel" />
      <Field label="Ano de construção (opcional)" value={v.builtYear?.toString() ?? ''} onChange={(e) => set('builtYear', num(e.target.value))} error={errors['identification.builtYear']} inputMode="numeric" />
      <Field label="Construtora (opcional)" value={v.builder ?? ''} onChange={(e) => set('builder', e.target.value)} error={errors['identification.builder']} />
    </div>
  );
}

// ---------- Etapa 2 ----------
function StepAddress({ data, update, errors }: StepProps) {
  const v = data.address ?? {};
  const [cepMsg, setCepMsg] = useState<string | null>(null);
  const set = (k: string, val: unknown) => update((d) => ({ ...d, address: { ...d.address, [k]: val } }));
  const lookup = async (cep: string) => {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepMsg('Buscando endereço…');
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { referrerPolicy: 'no-referrer' });
      const j = (await res.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (j.erro) {
        setCepMsg('CEP não encontrado. Preencha o endereço manualmente.');
        return;
      }
      update((d) => ({
        ...d,
        address: { ...d.address, street: d.address?.street || j.logradouro, neighborhood: d.address?.neighborhood || j.bairro, city: j.localidade, uf: j.uf },
      }));
      setCepMsg('Endereço preenchido pelo CEP. Confira e complete o número.');
    } catch {
      setCepMsg(null);
    }
  };
  const mapQuery = [v.street, v.number, v.city, v.uf].filter(Boolean).join(', ');
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <Field
        className="sm:col-span-2"
        label="CEP"
        value={v.cep ?? ''}
        onChange={(e) => {
          const m = maskCep(e.target.value);
          set('cep', m);
          if (m.length === 9) void lookup(m);
        }}
        error={errors['address.cep']}
        inputMode="numeric"
        autoComplete="postal-code"
        hint={<span aria-live="polite">{cepMsg}</span>}
        required
      />
      <Field className="sm:col-span-4" label="Logradouro" value={v.street ?? ''} onChange={(e) => set('street', e.target.value)} error={errors['address.street']} autoComplete="address-line1" required />
      <Field className="sm:col-span-2" label="Número" value={v.number ?? ''} onChange={(e) => set('number', e.target.value)} error={errors['address.number']} required />
      <Field className="sm:col-span-4" label="Complemento (opcional)" value={v.complement ?? ''} onChange={(e) => set('complement', e.target.value)} error={errors['address.complement']} />
      <Field className="sm:col-span-3" label="Bairro (opcional)" value={v.neighborhood ?? ''} onChange={(e) => set('neighborhood', e.target.value)} error={errors['address.neighborhood']} />
      <Field className="sm:col-span-2" label="Cidade" value={v.city ?? ''} onChange={(e) => set('city', e.target.value)} error={errors['address.city']} autoComplete="address-level2" required />
      <Field className="sm:col-span-1" label="UF" value={v.uf ?? ''} onChange={(e) => set('uf', e.target.value.toUpperCase().slice(0, 2))} error={errors['address.uf']} autoComplete="address-level1" required />
      <Field className="sm:col-span-6" label="Ponto de referência (opcional)" value={v.reference ?? ''} onChange={(e) => set('reference', e.target.value)} error={errors['address.reference']} hint="Ajuda a equipe técnica a chegar ao local" />
      {mapQuery.length > 10 && (
        <p className="sm:col-span-6">
          <a
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-2 hover:underline"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Conferir no mapa (abre em nova aba)
          </a>
        </p>
      )}
    </div>
  );
}

// ---------- Etapa 3 ----------
function newGroup(kind: string | undefined, index: number): Partial<IntakeGroup> {
  const horizontal = kind === 'horizontal' || kind === 'allotment' || kind === 'rural';
  if (horizontal) {
    return { kind: kind === 'allotment' || kind === 'rural' ? 'court' : 'street', name: `${kind === 'allotment' || kind === 'rural' ? 'Quadra' : 'Rua'} ${index + 1}`, unitKind: kind === 'horizontal' ? 'house' : 'lot', mode: 'sequence', from: 1, to: 20, prefix: '', pad: 0 };
  }
  return { kind: 'tower', name: `Torre ${String.fromCharCode(65 + (index % 26))}`, unitKind: kind === 'commercial' ? 'commercial_room' : 'apartment', mode: 'floors', floorFrom: 1, floorTo: 10, unitsPerFloor: 4, digits: 2 };
}

function StepStructure({ data, update, errors, totalUnits }: StepProps & { totalUnits: number }) {
  const p = data.profile ?? {};
  const groups = data.groups ?? [];
  const setP = (k: string, val: unknown) => update((d) => ({ ...d, profile: { ...d.profile, [k]: val } }));
  const setG = (i: number, patch: Partial<IntakeGroup>) => update((d) => ({ ...d, groups: (d.groups ?? []).map((g, j) => (j === i ? { ...g, ...patch } : g)) }));
  const removeG = (i: number) => update((d) => ({ ...d, groups: (d.groups ?? []).filter((_, j) => j !== i) }));
  const addG = (kindOverride?: 'vertical' | 'horizontal') => update((d) => ({ ...d, groups: [...(d.groups ?? []), newGroup(kindOverride ?? d.profile?.kind, (d.groups ?? []).length)] }));

  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Tipo do condomínio</legend>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
          {PROPERTY_KINDS.map((k) => (
            <label
              key={k}
              className={`flex min-h-[64px] cursor-pointer flex-col justify-center rounded-xl border-2 px-3 py-2 transition focus-within:ring-2 focus-within:ring-accent ${
                p.kind === k ? 'border-primary bg-primary/5' : 'border-ink-muted/20 hover:border-primary/50'
              }`}
            >
              <input type="radio" name="kind" value={k} checked={p.kind === k} onChange={() => setP('kind', k)} className="sr-only" />
              <span className="font-semibold">
                {p.kind === k ? '● ' : '○ '}
                {PROPERTY_KIND_LABELS[k].label}
              </span>
              <span className="text-xs text-ink-muted">{PROPERTY_KIND_LABELS[k].hint}</span>
            </label>
          ))}
        </div>
        {errors['profile.kind'] && <p className="mt-1 text-sm text-danger">{errors['profile.kind']}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">É condomínio fechado (com muro ou portaria controlando a entrada)?</legend>
          <div className="flex gap-2">
            {[
              [true, 'Sim, fechado'],
              [false, 'Não, aberto'],
            ].map(([val, label]) => (
              <label key={String(val)} className={`flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border-2 px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-accent ${p.gated === val ? 'border-primary bg-primary/5' : 'border-ink-muted/20'}`}>
                <input type="radio" name="gated" className="sr-only" checked={p.gated === val} onChange={() => setP('gated', val)} />
                {label as string}
              </label>
            ))}
          </div>
          {errors['profile.gated'] && <p className="mt-1 text-sm text-danger">{errors['profile.gated']}</p>}
        </fieldset>
        <SelectField label="Portaria" value={p.concierge ?? ''} onChange={(e) => setP('concierge', e.target.value || undefined)} error={errors['profile.concierge']}>
          <option value="">Escolha…</option>
          {CONCIERGE_KINDS.map((c) => (
            <option key={c} value={c}>
              {CONCIERGE_LABELS[c]}
            </option>
          ))}
        </SelectField>
        <Field label="Vagas de garagem no total (opcional)" inputMode="numeric" value={p.parkingSpots?.toString() ?? ''} onChange={(e) => setP('parkingSpots', num(e.target.value))} error={errors['profile.parkingSpots']} />
        <Field label="Elevadores (opcional)" inputMode="numeric" value={p.elevators?.toString() ?? ''} onChange={(e) => setP('elevators', num(e.target.value))} error={errors['profile.elevators']} />
        <Field label="Área total do terreno em m² (opcional)" inputMode="numeric" value={p.totalAreaM2?.toString() ?? ''} onChange={(e) => setP('totalAreaM2', num(e.target.value))} error={errors['profile.totalAreaM2']} />
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-semibold">Blocos, torres, ruas ou quadras</h2>
            <p className="text-sm text-ink-muted">Para cada um, diga como as unidades são numeradas. Nós geramos a lista.</p>
          </div>
          <p className="rounded-full bg-accent/10 px-3 py-1 text-sm font-semibold text-ink" aria-live="polite">
            {totalUnits} {totalUnits === 1 ? 'unidade' : 'unidades'}
          </p>
        </div>
        {errors.groups && <p className="mb-2 text-sm text-danger">{errors.groups}</p>}
        <ol className="space-y-3">
          {groups.map((g, i) => (
            <GroupCard key={i} index={i} g={g} errors={errors} onChange={(patch) => setG(i, patch)} onRemove={() => removeG(i)} />
          ))}
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} onClick={() => addG('vertical')}>
            + Torre ou bloco
          </button>
          <button type="button" className={buttonSecondary} onClick={() => addG('horizontal')}>
            + Rua ou quadra
          </button>
        </div>
      </div>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Observações sobre o condomínio (opcional)</span>
        <textarea
          className="block min-h-[96px] w-full rounded-lg border border-ink-muted/30 bg-surface p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          value={p.notes ?? ''}
          maxLength={1000}
          onChange={(e) => setP('notes', e.target.value)}
          placeholder="Ex.: torre C em construção, duas entradas (social e serviço)…"
        />
      </label>
    </div>
  );
}

function GroupCard({ g, index, errors, onChange, onRemove }: { g: Partial<IntakeGroup>; index: number; errors: Errors; onChange: (p: Partial<IntakeGroup>) => void; onRemove: () => void }) {
  const units = intakeGroupUnits(g);
  const e = (k: string) => errors[`groups.${index}.${k}`];
  const sample = units.length > 6 ? `${units.slice(0, 3).map((u) => u.code).join(', ')} … ${units.slice(-2).map((u) => u.code).join(', ')}` : units.map((u) => u.code).join(', ');
  return (
    <li className="rounded-xl border border-ink-muted/20 p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold">{g.name || INTAKE_GROUP_KIND_LABELS[g.kind ?? 'none']}</p>
        <button type="button" onClick={onRemove} className="min-h-[44px] px-2 text-sm font-medium text-danger hover:underline" aria-label={`Remover ${g.name || `grupo ${index + 1}`}`}>
          Remover
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Tipo" value={g.kind ?? ''} onChange={(ev) => onChange({ kind: ev.target.value as IntakeGroup['kind'] })} error={e('kind')}>
          {INTAKE_GROUP_KINDS.map((k) => (
            <option key={k} value={k}>
              {INTAKE_GROUP_KIND_LABELS[k]}
            </option>
          ))}
        </SelectField>
        {g.kind !== 'none' && <Field label="Nome" value={g.name ?? ''} onChange={(ev) => onChange({ name: ev.target.value })} error={e('name')} placeholder="Ex.: Torre A" />}
        <SelectField label="Tipo de unidade" value={g.unitKind ?? ''} onChange={(ev) => onChange({ unitKind: ev.target.value as IntakeGroup['unitKind'] })} error={e('unitKind')}>
          {UNIT_KINDS.map((k) => (
            <option key={k} value={k}>
              {UNIT_KIND_LABELS[k]}
            </option>
          ))}
        </SelectField>
      </div>
      <fieldset className="mt-3">
        <legend className="mb-1 text-sm font-medium">Como as unidades são numeradas?</legend>
        <div className="flex flex-wrap gap-2">
          {[
            ['floors', 'Por andar (101, 102…)'],
            ['sequence', 'Sequência (1, 2, 3…)'],
          ].map(([m, label]) => (
            <label key={m} className={`flex min-h-[44px] cursor-pointer items-center rounded-lg border-2 px-3 text-sm focus-within:ring-2 focus-within:ring-accent ${g.mode === m ? 'border-primary bg-primary/5 font-medium' : 'border-ink-muted/20'}`}>
              <input type="radio" className="sr-only" name={`mode-${index}`} checked={g.mode === m} onChange={() => onChange({ mode: m as IntakeGroup['mode'] })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {g.mode === 'floors' ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Primeiro andar" inputMode="numeric" value={g.floorFrom?.toString() ?? ''} onChange={(ev) => onChange({ floorFrom: num(ev.target.value) })} error={e('floorFrom')} hint="0 = térreo" />
          <Field label="Último andar" inputMode="numeric" value={g.floorTo?.toString() ?? ''} onChange={(ev) => onChange({ floorTo: num(ev.target.value) })} error={e('floorTo')} />
          <Field label="Unidades por andar" inputMode="numeric" value={g.unitsPerFloor?.toString() ?? ''} onChange={(ev) => onChange({ unitsPerFloor: num(ev.target.value) })} error={e('unitsPerFloor')} />
          <SelectField label="Final do número" value={String(g.digits ?? 2)} onChange={(ev) => onChange({ digits: Number(ev.target.value) })}>
            <option value="2">2 dígitos (101)</option>
            <option value="1">1 dígito (11)</option>
          </SelectField>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Prefixo (opcional)" value={g.prefix ?? ''} onChange={(ev) => onChange({ prefix: ev.target.value })} placeholder="Ex.: Casa " />
          <Field label="Número inicial" inputMode="numeric" value={g.from?.toString() ?? ''} onChange={(ev) => onChange({ from: num(ev.target.value) })} error={e('from')} />
          <Field label="Número final" inputMode="numeric" value={g.to?.toString() ?? ''} onChange={(ev) => onChange({ to: num(ev.target.value) })} error={e('to')} />
          <SelectField label="Zeros à esquerda" value={String(g.pad ?? 0)} onChange={(ev) => onChange({ pad: Number(ev.target.value) })}>
            <option value="0">Não (1, 2)</option>
            <option value="2">Sim (01, 02)</option>
            <option value="3">Sim (001, 002)</option>
          </SelectField>
        </div>
      )}
      <p className="mt-3 rounded-lg bg-surface-muted p-2 text-sm" aria-live="polite">
        <strong>{units.length}</strong> {units.length === 1 ? 'unidade' : 'unidades'}
        {units.length > 0 && <span className="text-ink-muted">: {sample}</span>}
      </p>
    </li>
  );
}

// ---------- Etapa 4 ----------
function StepAmenities({ data, update, errors }: StepProps) {
  const amenities = data.amenities ?? [];
  const infra = new Set(data.infrastructure ?? []);
  const has = (key: string) => amenities.some((a) => a.key === key);
  const toggle = (key: IntakeAmenity['key']) =>
    update((d) => {
      const list = d.amenities ?? [];
      if (key === 'other') return { ...d, amenities: [...list, { key, quantity: 1, bookable: false }] };
      return { ...d, amenities: list.some((a) => a.key === key) ? list.filter((a) => a.key !== key) : [...list, { key, quantity: 1, bookable: ['party_room', 'gourmet', 'barbecue', 'court_multi', 'court_tennis', 'court_padel', 'meeting_room', 'cinema', 'game_room'].includes(key) }] };
    });
  const setA = (i: number, patch: Partial<IntakeAmenity>) => update((d) => ({ ...d, amenities: (d.amenities ?? []).map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const removeA = (i: number) => update((d) => ({ ...d, amenities: (d.amenities ?? []).filter((_, j) => j !== i) }));
  const toggleInfra = (k: string) => update((d) => ({ ...d, infrastructure: infra.has(k) ? (d.infrastructure ?? []).filter((x) => x !== k) : [...(d.infrastructure ?? []), k] }));

  return (
    <div className="space-y-7">
      {AMENITY_GROUPS.map((group) => (
        <fieldset key={group}>
          <legend className="mb-2 text-sm font-semibold">{AMENITY_GROUP_LABELS[group]}</legend>
          <div className="flex flex-wrap gap-2">
            {AMENITY_CATALOG.filter((a) => a.group === group).map((a) => (
              <button
                key={a.key}
                type="button"
                aria-pressed={a.key === 'other' ? undefined : has(a.key)}
                onClick={() => toggle(a.key)}
                className={`min-h-[44px] rounded-full border-2 px-4 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  a.key !== 'other' && has(a.key) ? 'border-primary bg-primary text-white' : 'border-ink-muted/25 hover:border-primary'
                }`}
              >
                {a.key === 'other' ? '+ Outra área' : `${has(a.key) ? '✓ ' : ''}${a.label}`}
              </button>
            ))}
          </div>
        </fieldset>
      ))}

      {amenities.length > 0 && (
        <div>
          <h2 className="mb-1 font-semibold">Detalhes das áreas escolhidas</h2>
          <p className="mb-3 text-sm text-ink-muted">Horário e capacidade ajudam a montar as regras de reserva depois.</p>
          <ul className="space-y-3">
            {amenities.map((a, i) => (
              <li key={i} className="rounded-xl border border-ink-muted/20 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="font-semibold">{a.key === 'other' ? a.name || 'Outra área' : amenityLabel(a.key ?? '')}</p>
                  <button type="button" className="min-h-[44px] px-2 text-sm font-medium text-danger hover:underline" onClick={() => removeA(i)} aria-label={`Remover ${a.key === 'other' ? a.name || 'outra área' : amenityLabel(a.key ?? '')}`}>
                    Remover
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  {a.key === 'other' && <Field className="sm:col-span-4" label="Nome da área" value={a.name ?? ''} onChange={(e) => setA(i, { name: e.target.value })} error={errors[`amenities.${i}.name`]} />}
                  <Field label="Quantidade" inputMode="numeric" value={a.quantity?.toString() ?? ''} onChange={(e) => setA(i, { quantity: num(e.target.value) })} error={errors[`amenities.${i}.quantity`] ?? errors[`amenities.${i}.key`]} />
                  <Field label="Capacidade (pessoas)" inputMode="numeric" value={a.capacity?.toString() ?? ''} onChange={(e) => setA(i, { capacity: num(e.target.value) })} error={errors[`amenities.${i}.capacity`]} />
                  <Field className="sm:col-span-2" label="Horário de uso" value={a.hours ?? ''} onChange={(e) => setA(i, { hours: e.target.value })} placeholder="Ex.: 8h às 22h" error={errors[`amenities.${i}.hours`]} />
                </div>
                <Checkbox label="Precisa de reserva" checked={Boolean(a.bookable)} onChange={(e) => setA(i, { bookable: e.target.checked })} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <fieldset>
        <legend className="mb-1 text-sm font-semibold">Infraestrutura e segurança</legend>
        <p className="mb-2 text-sm text-ink-muted">Marque o que o condomínio já tem. Ajuda a SECURITY3C a planejar portaria, câmeras e manutenção.</p>
        <div className="grid gap-x-4 sm:grid-cols-2">
          {INFRA_CATALOG.map((it) => (
            <Checkbox key={it.key} label={it.label} checked={infra.has(it.key)} onChange={() => toggleInfra(it.key)} />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

// ---------- Etapa 5 ----------
type Pending = { id: string; name: string; status: 'sending' | 'error'; message?: string };

function StepFiles({ token, files, setFiles }: { token: string; files: IntakeFileView[]; setFiles: (fn: (f: IntakeFileView[]) => IntakeFileView[]) => void }) {
  const [kind, setKind] = useState<IntakeFileKind>('floor_plan');
  const [pending, setPending] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => Object.values(previews).forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const send = async (list: FileList | File[]) => {
    for (const file of Array.from(list)) {
      const pid = crypto.randomUUID();
      if (file.size > INTAKE_MAX_FILE_BYTES) {
        setPending((p) => [...p, { id: pid, name: file.name, status: 'error', message: 'Maior que 15 MB' }]);
        continue;
      }
      setPending((p) => [...p, { id: pid, name: file.name, status: 'sending' }]);
      const r = await call<IntakeFileView>(token, 'POST', `files?kind=${kind}`, file, { 'x-file-name': encodeURIComponent(file.name) });
      if (r.ok) {
        setPending((p) => p.filter((x) => x.id !== pid));
        setFiles((f) => [...f, r.data]);
        if (r.data.mime.startsWith('image/')) setPreviews((pv) => ({ ...pv, [r.data.id]: URL.createObjectURL(file) }));
      } else {
        setPending((p) => p.map((x) => (x.id === pid ? { ...x, status: 'error', message: r.error.message } : x)));
      }
    }
  };

  const remove = async (f: IntakeFileView) => {
    const r = await call<null>(token, 'DELETE', `files/${f.id}`);
    if (r.ok) setFiles((list) => list.filter((x) => x.id !== f.id));
  };

  const full = files.length >= INTAKE_MAX_FILES;
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">O que você vai enviar?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(INTAKE_FILE_KIND_LABELS) as IntakeFileKind[]).map((k) => (
            <label key={k} className={`flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border-2 px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-accent ${kind === k ? 'border-primary bg-primary/5' : 'border-ink-muted/20'}`}>
              <input type="radio" className="sr-only" name="file-kind" checked={kind === k} onChange={() => setKind(k)} />
              {INTAKE_FILE_KIND_LABELS[k]}
            </label>
          ))}
        </div>
      </fieldset>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!full) void send(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition ${drag ? 'border-accent bg-accent/5' : 'border-ink-muted/30'}`}
      >
        <p className="font-medium">Arraste os arquivos aqui</p>
        <p className="mb-3 text-sm text-ink-muted">PDF, PNG, JPG ou WEBP, até 15 MB cada ({files.length} de {INTAKE_MAX_FILES})</p>
        <input ref={inputRef} id="arquivos" type="file" multiple accept=".pdf,image/png,image/jpeg,image/webp" capture={kind === 'photo' ? 'environment' : undefined} className="sr-only" onChange={(e) => e.target.files && void send(e.target.files).then(() => (e.target.value = ''))} disabled={full} />
        <label htmlFor="arquivos" className={`${buttonPrimary} cursor-pointer ${full ? 'pointer-events-none opacity-60' : ''}`}>
          {kind === 'photo' ? 'Escolher ou tirar fotos' : 'Escolher arquivos'}
        </label>
        <p className="mt-3 text-xs text-ink-muted">Sem planta? Um croqui à mão, fotografado, já ajuda muito.</p>
      </div>

      <ul className="space-y-2" aria-live="polite">
        {pending.map((p) => (
          <li key={p.id} className={`flex items-center justify-between rounded-lg border p-3 text-sm ${p.status === 'error' ? 'border-danger/30 bg-danger/5' : 'border-ink-muted/20'}`}>
            <span className="truncate">{p.name}</span>
            {p.status === 'sending' ? (
              <span className="text-ink-muted">Enviando…</span>
            ) : (
              <span className="flex items-center gap-2 text-danger">
                {p.message}
                <button type="button" className="min-h-[44px] px-2 font-medium underline" onClick={() => setPending((l) => l.filter((x) => x.id !== p.id))}>
                  Fechar
                </button>
              </span>
            )}
          </li>
        ))}
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-lg border border-ink-muted/20 p-2 text-sm">
            {previews[f.id] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previews[f.id]} alt="" className="h-12 w-12 rounded-md object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-md bg-surface-muted text-xs font-semibold text-ink-muted" aria-hidden>
                {f.mime === 'application/pdf' ? 'PDF' : 'IMG'}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{f.name}</span>
              <span className="text-ink-muted">
                {INTAKE_FILE_KIND_LABELS[f.kind]} · {fmtSize(f.sizeBytes)}
              </span>
            </span>
            <button type="button" className="min-h-[44px] px-2 font-medium text-danger hover:underline" onClick={() => void remove(f)} aria-label={`Remover ${f.name}`}>
              Remover
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Etapa 6 ----------
function StepSyndic({ data, update, errors }: StepProps) {
  const v = data.syndic ?? {};
  const set = (k: string, val: unknown) => update((d) => ({ ...d, syndic: { ...d.syndic, [k]: val } }));
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">O convite de acesso ao MEUCONDOMINIO vai para este e-mail depois da aprovação. Use um e-mail que só o síndico acessa.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Nome completo do síndico" value={v.name ?? ''} onChange={(e) => set('name', e.target.value)} error={errors['syndic.name']} autoComplete="name" required />
        <Field label="E-mail" type="email" value={v.email ?? ''} onChange={(e) => set('email', e.target.value)} error={errors['syndic.email']} autoComplete="email" required />
        <Field label="Celular com DDD" value={v.phone ?? ''} onChange={(e) => set('phone', maskPhone(e.target.value))} error={errors['syndic.phone']} inputMode="tel" autoComplete="tel" required />
        <Field label="Fim do mandato" type="date" value={v.mandateEnd ?? ''} onChange={(e) => set('mandateEnd', e.target.value)} error={errors['syndic.mandateEnd']} required />
      </div>
      <Checkbox label="É síndico profissional (não mora no condomínio)" checked={Boolean(v.isProfessional)} onChange={(e) => set('isProfessional', e.target.checked)} />
    </div>
  );
}

// ---------- Etapa 7 ----------
function StepReview({
  token,
  data,
  files,
  totalUnits,
  goto,
  onSubmitted,
  privacyVersion,
}: {
  token: string;
  data: PropertyIntakeDraft;
  files: IntakeFileView[];
  totalUnits: number;
  goto: (n: number) => void;
  onSubmitted: (at: string) => void;
  privacyVersion: string;
}) {
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [declareTruth, setDeclareTruth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = propertyIntakeDataSchema.safeParse(data);
  const issues = check.success ? [] : check.error.issues;
  const bySection = issues.reduce<Record<number, number>>((acc, i) => {
    const s = SECTION_STEP[String(i.path[0])] ?? 0;
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const id = data.identification ?? {};
  const ad = data.address ?? {};
  const pr = data.profile ?? {};
  const sy = data.syndic ?? {};

  const submit = async () => {
    setError(null);
    const body = { data, acceptPrivacy, declareTruth, privacyVersion };
    const r = intakeSubmitRequestSchema.safeParse(body);
    if (!r.success) {
      setError(r.error.issues[0]?.message ?? 'Confira a ficha');
      return;
    }
    setBusy(true);
    const res = await call<{ submittedAt: string }>(token, 'POST', 'submit', body);
    setBusy(false);
    if (res.ok) onSubmitted(res.data.submittedAt);
    else setError(res.error.message);
  };

  return (
    <div className="space-y-5">
      {issues.length > 0 && (
        <Alert kind="error">
          Faltam {issues.length} {issues.length === 1 ? 'informação' : 'informações'} para enviar:
          <ul className="mt-2 space-y-1">
            {Object.entries(bySection).map(([s, n]) => (
              <li key={s}>
                <button type="button" className="min-h-[44px] font-medium underline" onClick={() => goto(Number(s))}>
                  {STEPS[Number(s)]!.title}: {n} {n === 1 ? 'pendência' : 'pendências'}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Summary title="Identificação" onEdit={() => goto(0)}>
          <p className="font-medium">{id.legalName || '—'}</p>
          <p>CNPJ {id.cnpj || '—'}</p>
          {id.tradeName && <p>{id.tradeName}</p>}
        </Summary>
        <Summary title="Endereço" onEdit={() => goto(1)}>
          <p>
            {[ad.street, ad.number].filter(Boolean).join(', ') || '—'}
            {ad.complement ? ` — ${ad.complement}` : ''}
          </p>
          <p>{[ad.neighborhood, ad.city, ad.uf].filter(Boolean).join(' · ')}</p>
          <p>CEP {ad.cep || '—'}</p>
        </Summary>
        <Summary title="Tipo e estrutura" onEdit={() => goto(2)}>
          <p>
            {pr.kind ? PROPERTY_KIND_LABELS[pr.kind].label : '—'}
            {pr.gated !== undefined ? (pr.gated ? ' · fechado' : ' · aberto') : ''}
            {pr.concierge ? ` · portaria: ${CONCIERGE_LABELS[pr.concierge].toLowerCase()}` : ''}
          </p>
          <p className="font-medium">
            {(data.groups ?? []).length} {(data.groups ?? []).length === 1 ? 'grupo' : 'grupos'} · {totalUnits} unidades
          </p>
          <p className="text-ink-muted">{(data.groups ?? []).map((g) => g.name || INTAKE_GROUP_KIND_LABELS[g.kind ?? 'none']).join(', ')}</p>
        </Summary>
        <Summary title="Áreas comuns" onEdit={() => goto(3)}>
          <p>{(data.amenities ?? []).map((a) => (a.key === 'other' ? a.name : amenityLabel(a.key ?? ''))).join(', ') || 'Nenhuma marcada'}</p>
          <p className="text-ink-muted">{(data.infrastructure ?? []).length} itens de infraestrutura</p>
        </Summary>
        <Summary title="Plantas e fotos" onEdit={() => goto(4)}>
          <p>{files.length ? `${files.length} ${files.length === 1 ? 'arquivo' : 'arquivos'}` : 'Nenhum arquivo (recomendado enviar)'}</p>
        </Summary>
        <Summary title="Síndico" onEdit={() => goto(5)}>
          <p className="font-medium">{sy.name || '—'}</p>
          <p>{sy.email || '—'}</p>
          <p>{sy.phone || ''}</p>
        </Summary>
      </div>

      <div className="space-y-1 rounded-xl bg-surface-muted p-4">
        <Checkbox
          label={
            <>
              Li e aceito a{' '}
              <a href="/privacidade" target="_blank" rel="noopener" className="font-medium text-primary underline">
                Política de Privacidade
              </a>
              . Os dados do síndico são usados só para o cadastro e o acesso ao sistema.
            </>
          }
          checked={acceptPrivacy}
          onChange={(e) => setAcceptPrivacy(e.target.checked)}
        />
        <Checkbox label="Declaro que as informações são verdadeiras e que tenho autorização do condomínio para enviá-las." checked={declareTruth} onChange={(e) => setDeclareTruth(e.target.checked)} />
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="flex flex-wrap justify-between gap-3">
        <button type="button" className={buttonSecondary} onClick={() => goto(5)}>
          Voltar
        </button>
        <button type="button" className={buttonPrimary} onClick={() => void submit()} disabled={busy || issues.length > 0 || !acceptPrivacy || !declareTruth} aria-disabled={busy || issues.length > 0}>
          {busy ? 'Enviando…' : 'Enviar ficha para a SECURITY3C'}
        </button>
      </div>
    </div>
  );
}

function Summary({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-ink-muted/20 p-4 text-sm">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" className="min-h-[44px] px-2 text-sm font-medium text-primary hover:underline" onClick={onEdit} aria-label={`Editar ${title}`}>
          Editar
        </button>
      </div>
      {children}
    </div>
  );
}
