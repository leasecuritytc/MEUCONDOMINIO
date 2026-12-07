'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  RESIDENT_MAX_PEOPLE,
  RESIDENT_MAX_VEHICLES,
  SIGNUP_RELATION_LABELS,
  SIGNUP_RELATIONS,
  VEHICLE_KIND_LABELS,
  VEHICLE_KINDS,
  residentSignupSchema,
  type ResidentLinkPublicView,
  type SignupPerson,
  type SignupVehicle,
} from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary } from '@/components/ui/field';

type Errors = Record<string, string>;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });

const emptyPerson = (first: boolean): SignupPerson => ({
  fullName: '',
  relation: first ? 'owner' : 'dependent',
  phone: '',
  email: '',
  isFinancialResponsible: first,
});
const emptyVehicle = (): SignupVehicle => ({ kind: 'car', plate: '', brand: '', model: '', color: '' });

/** Formulário do morador: unidade, quem mora e veículos. Sem conta e sem CPF; o síndico confere antes de entrar no sistema. */
export function ResidentSignupForm({ token, view }: { token: string; view: ResidentLinkPublicView }) {
  const groups = useMemo(() => Array.from(new Set(view.units.map((u) => u.group ?? ''))), [view.units]);
  const [group, setGroup] = useState(groups.length === 1 ? groups[0]! : '');
  const [unitId, setUnitId] = useState('');
  const [people, setPeople] = useState<SignupPerson[]>([emptyPerson(true)]);
  const [vehicles, setVehicles] = useState<SignupVehicle[]>([]);
  const [accept, setAccept] = useState(false);
  const [truth, setTruth] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [tried, setTried] = useState(false);

  // Depois da primeira tentativa, os erros acompanham a digitação: some o aviso do campo assim que ele fica certo.
  useEffect(() => {
    if (!tried) return;
    const v = residentSignupSchema.safeParse({ unitId, people, vehicles, acceptPrivacy: accept, declareTruth: truth, privacyVersion: view.privacyVersion });
    const errs: Errors = {};
    if (!v.success) for (const i of v.error.issues) errs[i.path.join('.')] ??= i.message;
    setErrors(errs);
  }, [tried, unitId, people, vehicles, accept, truth, view.privacyVersion]);

  const units = view.units.filter((u) => (u.group ?? '') === group);
  const unit = view.units.find((u) => u.id === unitId);
  const setP = (i: number, patch: Partial<SignupPerson>) =>
    setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : patch.isFinancialResponsible ? { ...p, isFinancialResponsible: false } : p)));
  const setV = (i: number, patch: Partial<SignupVehicle>) => setVehicles((vs) => vs.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFail(null);
    const payload = { unitId, people, vehicles, acceptPrivacy: accept, declareTruth: truth, privacyVersion: view.privacyVersion };
    const v = residentSignupSchema.safeParse(payload);
    setTried(true);
    if (!v.success) {
      const errs: Errors = {};
      for (const i of v.error.issues) errs[i.path.join('.')] ??= i.message;
      setErrors(errs);
      setTimeout(() => summaryRef.current?.focus(), 30);
      return;
    }
    setErrors({});
    setBusy(true);
    const res = await fetch('/api/morador', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-resident-token': token },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setDone(((await res.json()) as { submittedAt: string }).submittedAt);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const err = (await res?.json().catch(() => null)) as { message?: string; fields?: Record<string, string> } | null;
    if (err?.fields) setErrors(err.fields);
    setFail(err?.message ?? 'Não foi possível enviar agora. Confira a internet e tente de novo.');
  };

  if (done) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="mb-8 rounded-2xl border-b-4 border-gold bg-brand px-6 py-8 text-brand-ink shadow-lg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/security3c-selo.png" alt="SECURITY3C" width={70} height={81} className="mx-auto mb-4 h-[81px] w-[70px]" />
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">{view.tenantName}</p>
        </div>
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-3xl text-success" aria-hidden>
          ✓
        </div>
        <h1 className="mb-3 text-2xl font-semibold" tabIndex={-1}>
          Cadastro enviado. Obrigado!
        </h1>
        <p className="text-ink-muted">
          Recebemos o cadastro da unidade {unit ? [unit.group, unit.code].filter(Boolean).join(' · ') : ''} em{' '}
          {new Date(done).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })}. O síndico vai conferir e, depois
          da aprovação, as pessoas e os veículos passam a valer na portaria.
        </p>
      </div>
    );
  }

  const nErr = Object.keys(errors).length;
  return (
    <div className="mx-auto w-full max-w-3xl px-4">
      <header className="-mx-4 mb-6 border-b-2 border-gold bg-brand px-4 pb-4 pt-4 text-brand-ink shadow-md sm:mx-0 sm:rounded-b-2xl sm:px-6">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/security3c-selo.png" alt="SECURITY3C" width={34} height={40} className="h-10 w-[34px]" />
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] text-gold">MEUCONDOMINIO</p>
            <p className="text-sm font-medium">Cadastro de moradores · {view.tenantName}</p>
          </div>
        </div>
      </header>

      <div className="relative mb-6 overflow-hidden rounded-2xl bg-brand p-6 text-brand-ink shadow-lg sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gold/20 blur-3xl" />
        <p className="relative text-xs font-semibold uppercase tracking-[0.18em] text-gold">{view.groupName ? `Link do ${view.groupName}` : view.label}</p>
        <h1 className="relative mt-2 text-2xl font-semibold leading-tight sm:text-3xl">Cadastre quem mora na sua unidade</h1>
        <ul className="relative mt-5 grid gap-2 text-sm sm:grid-cols-3">
          <li className="rounded-xl border border-gold/30 bg-white/5 p-3">
            <strong className="block text-gold">2 minutos</strong>Unidade, pessoas e veículos. Não pedimos CPF.
          </li>
          <li className="rounded-xl border border-gold/30 bg-white/5 p-3">
            <strong className="block text-gold">Conferido pelo síndico</strong>Os dados só valem depois da aprovação.
          </li>
          <li className="rounded-xl border border-gold/30 bg-white/5 p-3">
            <strong className="block text-gold">Link válido</strong>até {fmtDate(view.expiresAt)}.
          </li>
        </ul>
      </div>

      <form onSubmit={submit} noValidate className="space-y-6">
        {nErr > 0 && (
          <div ref={summaryRef} tabIndex={-1} className="focus:outline-none">
            <Alert kind="error">Confira {nErr === 1 ? 'o campo destacado' : `os ${nErr} campos destacados`} antes de enviar.</Alert>
          </div>
        )}

        <Section n={1} title="Sua unidade" hint="Escolha o bloco e o número.">
          <div className="grid gap-4 sm:grid-cols-2">
            {groups.length > 1 && (
              <SelectField
                label="Bloco, torre, rua ou quadra"
                value={group}
                onChange={(e) => {
                  setGroup(e.target.value);
                  setUnitId('');
                }}
              >
                <option value="">Escolha…</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g || 'Sem bloco'}
                  </option>
                ))}
              </SelectField>
            )}
            <SelectField
              label="Unidade"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              error={errors.unitId}
              disabled={groups.length > 1 && !group}
              hint={groups.length > 1 && !group ? 'Escolha primeiro o bloco' : undefined}
            >
              <option value="">Escolha…</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </SelectField>
          </div>
        </Section>

        <Section n={2} title="Quem mora" hint="Comece por você. Marque quem paga a taxa do condomínio.">
          {errors.people && <p className="mb-3 text-sm text-danger">{errors.people}</p>}
          <ol className="space-y-4">
            {people.map((p, i) => (
              <li key={i} className="rounded-xl border border-ink-muted/20 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="font-semibold">{i === 0 ? 'Você' : `Pessoa ${i + 1}`}</p>
                  {i > 0 && (
                    <button
                      type="button"
                      className="min-h-[44px] px-2 text-sm font-medium text-danger underline"
                      onClick={() => setPeople((ps) => ps.filter((_, j) => j !== i))}
                    >
                      Remover
                    </button>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Nome completo"
                    value={p.fullName}
                    onChange={(e) => setP(i, { fullName: e.target.value })}
                    error={errors[`people.${i}.fullName`]}
                    autoComplete={i === 0 ? 'name' : 'off'}
                  />
                  <SelectField
                    label="Vínculo com a unidade"
                    value={p.relation}
                    onChange={(e) => setP(i, { relation: e.target.value as SignupPerson['relation'] })}
                    error={errors[`people.${i}.relation`]}
                  >
                    {SIGNUP_RELATIONS.map((r) => (
                      <option key={r} value={r}>
                        {SIGNUP_RELATION_LABELS[r]}
                      </option>
                    ))}
                  </SelectField>
                  <Field
                    label={i === 0 ? 'Celular com DDD' : 'Celular com DDD (opcional)'}
                    inputMode="tel"
                    autoComplete={i === 0 ? 'tel' : 'off'}
                    value={p.phone ?? ''}
                    onChange={(e) => setP(i, { phone: e.target.value })}
                    error={errors[`people.${i}.phone`]}
                    placeholder="(11) 91234-5678"
                  />
                  <Field
                    label="E-mail (opcional)"
                    type="email"
                    value={p.email ?? ''}
                    onChange={(e) => setP(i, { email: e.target.value })}
                    error={errors[`people.${i}.email`]}
                  />
                  <div className="sm:col-span-2">
                    <Checkbox
                      label="Responsável pelo pagamento da taxa do condomínio"
                      checked={Boolean(p.isFinancialResponsible)}
                      onChange={(e) => setP(i, { isFinancialResponsible: e.target.checked })}
                      error={errors[`people.${i}.isFinancialResponsible`]}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {people.length < RESIDENT_MAX_PEOPLE && (
            <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => setPeople((ps) => [...ps, emptyPerson(false)])}>
              + Adicionar pessoa
            </button>
          )}
        </Section>

        <Section n={3} title="Veículos" hint="Carros, motos e bicicletas que usam a garagem. A placa ajuda a portaria a liberar a entrada.">
          {vehicles.length === 0 && <p className="mb-3 text-sm text-ink-muted">Nenhum veículo. Se não tiver, pode pular esta parte.</p>}
          <ol className="space-y-4">
            {vehicles.map((v, i) => (
              <li key={i} className="rounded-xl border border-ink-muted/20 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="font-semibold">Veículo {i + 1}</p>
                  <button
                    type="button"
                    className="min-h-[44px] px-2 text-sm font-medium text-danger underline"
                    onClick={() => setVehicles((vs) => vs.filter((_, j) => j !== i))}
                  >
                    Remover
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <SelectField label="Tipo" value={v.kind} onChange={(e) => setV(i, { kind: e.target.value as SignupVehicle['kind'] })}>
                    {VEHICLE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {VEHICLE_KIND_LABELS[k]}
                      </option>
                    ))}
                  </SelectField>
                  {v.kind !== 'bicycle' && (
                    <Field
                      label="Placa"
                      value={v.plate ?? ''}
                      onChange={(e) => setV(i, { plate: e.target.value.toUpperCase() })}
                      error={errors[`vehicles.${i}.plate`]}
                      placeholder="ABC1D23"
                      autoCapitalize="characters"
                    />
                  )}
                  <Field label="Modelo (opcional)" value={v.model ?? ''} onChange={(e) => setV(i, { model: e.target.value })} placeholder="Ex.: Onix" />
                  <Field label="Marca (opcional)" value={v.brand ?? ''} onChange={(e) => setV(i, { brand: e.target.value })} />
                  <Field label="Cor (opcional)" value={v.color ?? ''} onChange={(e) => setV(i, { color: e.target.value })} />
                </div>
              </li>
            ))}
          </ol>
          {vehicles.length < RESIDENT_MAX_VEHICLES && (
            <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => setVehicles((vs) => [...vs, emptyVehicle()])}>
              + Adicionar veículo
            </button>
          )}
        </Section>

        <Section n={4} title="Confirmar e enviar">
          <div className="space-y-3">
            <Checkbox
              label={
                <>
                  Li e aceito a{' '}
                  <a href="/privacidade" target="_blank" rel="noopener" className="font-medium text-primary underline">
                    Política de Privacidade
                  </a>
                  . Os dados servem para o condomínio identificar moradores e veículos.
                </>
              }
              checked={accept}
              onChange={(e) => setAccept(e.target.checked)}
              error={errors.acceptPrivacy}
            />
            <Checkbox
              label="Declaro que as informações são verdadeiras e que as pessoas cadastradas sabem deste cadastro."
              checked={truth}
              onChange={(e) => setTruth(e.target.checked)}
              error={errors.declareTruth}
            />
          </div>
          {fail && (
            <div className="mt-4">
              <Alert kind="error">{fail}</Alert>
            </div>
          )}
          <button type="submit" className={`${buttonPrimary} mt-5 w-full sm:w-auto`} disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar cadastro'}
          </button>
        </Section>
      </form>
    </div>
  );
}

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`sec-${n}`} className="rounded-2xl border-t-4 border-gold bg-surface p-5 shadow-sm sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Parte {n} de 4</p>
      <h2 id={`sec-${n}`} className="text-xl font-semibold">
        {title}
      </h2>
      {hint && <p className="mb-4 text-sm text-ink-muted">{hint}</p>}
      {!hint && <div className="mb-4" />}
      {children}
    </section>
  );
}
