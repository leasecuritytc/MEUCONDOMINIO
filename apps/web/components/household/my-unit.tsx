'use client';

import { useState, type FormEvent } from 'react';
import {
  EMPLOYMENT_TYPE_LABELS,
  OCCUPANCY_LABELS,
  PET_SIZES,
  PET_SIZE_LABELS,
  PET_SPECIES,
  PET_SPECIES_LABELS,
  STAFF_FUNCTION_LABELS,
  VEHICLE_KINDS,
  VEHICLE_KIND_LABELS,
  petInputSchema,
  staffInputSchema,
  vehicleInputSchema,
  type AccessWindow,
  type EmploymentType,
  type HouseholdView,
  type MyProfile,
  type PetView,
  type StaffFunction,
  type StaffListItem,
  type UnitDetail,
  type VehicleView,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { AccessBadge } from '@/components/staff/badges';
import { DEFAULT_WINDOW, WindowEditor } from '@/components/staff/window-editor';
import { bff } from '@/lib/client-api';
import { strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { HouseholdPanel } from './household-panel';

type Modal = { kind: 'vehicle'; item?: VehicleView } | { kind: 'pet'; item?: PetView } | { kind: 'staff' } | { kind: 'end'; type: 'vehicles' | 'pets'; id: string; label: string } | null;
const UNIT_STAFF_FUNCTIONS: StaffFunction[] = ['housekeeper', 'nanny', 'caregiver', 'driver', 'cook', 'gardener', 'other'];
const UNIT_EMPLOYMENT: EmploymentType[] = ['freelancer', 'clt', 'temporary'];
const todayLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const plateFmt = (p: string | null) => (p ? (/^[A-Z]{3}\d{4}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p) : 'sem placa');

/** "Minha unidade": o titular cuida do próprio lar, veículos, pets e colaboradores. */
export function MyUnit({
  initial,
  initialHousehold,
  initialStaff,
  profile,
  canWrite,
  unitLabel,
}: {
  initial: UnitDetail;
  initialHousehold: HouseholdView;
  initialStaff: StaffListItem[];
  profile: MyProfile;
  canWrite: boolean;
  unitLabel: string;
}) {
  const [unit, setUnit] = useState(initial);
  const [staff, setStaff] = useState(initialStaff);
  const [modal, setModal] = useState<Modal>(null);
  const [windows, setWindows] = useState<AccessWindow[]>([DEFAULT_WINDOW]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [optIn, setOptIn] = useState(profile.directoryOptIn);
  const base = `me/units/${unit.id}`;

  async function reload() {
    const r = await bff<{ unit: UnitDetail; staff: StaffListItem[] }>('GET', base);
    if (r.ok) (setUnit(r.data.unit), setStaff(r.data.staff));
  }

  const open = (m: Modal) => (setErrors({}), setBanner(null), setWindows([DEFAULT_WINDOW]), setModal(m));

  async function send(method: 'POST' | 'PATCH', path: string, body: unknown, done: string) {
    setBusy(true);
    const r = await bff(method, path, body);
    setBusy(false);
    if (!r.ok) {
      setBanner(r.error.message);
      setErrors(r.error.fields ?? {});
      return false;
    }
    setModal(null);
    setNotice(done);
    await reload();
    return true;
  }

  function onVehicle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(vehicleInputSchema, { kind: f.get('kind'), plate: strOrUndef(f.get('plate')), brand: strOrUndef(f.get('brand')), model: strOrUndef(f.get('model')), color: strOrUndef(f.get('color')) });
    if (!v.ok) return setErrors(v.errors);
    const item = modal?.kind === 'vehicle' ? modal.item : undefined;
    void send(item ? 'PATCH' : 'POST', item ? `${base}/vehicles/${item.id}` : `${base}/vehicles`, v.data, item ? 'Veículo atualizado.' : 'Veículo cadastrado.');
  }

  function onPet(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(petInputSchema, { name: f.get('name'), species: f.get('species'), breed: strOrUndef(f.get('breed')), size: strOrUndef(f.get('size')) });
    if (!v.ok) return setErrors(v.errors);
    const item = modal?.kind === 'pet' ? modal.item : undefined;
    void send(item ? 'PATCH' : 'POST', item ? `${base}/pets/${item.id}` : `${base}/pets`, v.data, item ? 'Pet atualizado.' : 'Pet cadastrado.');
  }

  function onEnd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (modal?.kind !== 'end') return;
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 3) return setErrors({ reason: 'Informe o motivo' });
    void send('POST', `${base}/${modal.type}/${modal.id}/end`, { reason }, 'Removido do cadastro. O histórico fica guardado.');
  }

  function onStaff(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = validate(staffInputSchema, {
      person: { fullName: f.get('fullName'), phone: strOrUndef(f.get('phone')) },
      scope: 'unit_staff',
      unitId: unit.id,
      function: f.get('function'),
      employmentType: f.get('employmentType'),
      accessWindows: windows,
      validFrom: f.get('validFrom'),
      validTo: strOrUndef(f.get('validTo')) ?? null,
    });
    if (!v.ok) return setErrors(Object.fromEntries(Object.entries(v.errors).map(([k, m]) => [k.replace(/^person\./, ''), m])));
    void send('POST', `${base}/staff`, v.data, 'Colaborador cadastrado. O acesso vale nas janelas definidas.');
  }

  async function suspendNow(s: StaffListItem) {
    setBusy(true);
    const r = await bff('POST', `${base}/staff/${s.id}/suspend`, { reason: 'Suspenso pelo titular da unidade' });
    setBusy(false);
    if (!r.ok) return setNotice(r.error.message);
    setNotice(`Acesso de ${s.fullName} suspenso a partir de agora.`);
    await reload();
  }
  async function reactivate(s: StaffListItem) {
    setBusy(true);
    const r = await bff('POST', `${base}/staff/${s.id}/reactivate`, {});
    setBusy(false);
    if (!r.ok) return setNotice(r.error.message);
    setNotice(`Acesso de ${s.fullName} reativado.`);
    await reload();
  }

  async function toggleOptIn() {
    const next = !optIn;
    setOptIn(next);
    const r = await bff('PATCH', 'me/directory-opt-in', { optIn: next });
    if (!r.ok) (setOptIn(!next), setNotice(r.error.message));
    else setNotice(next ? 'Seu contato aparece no diretório de moradores.' : 'Seu contato saiu do diretório de moradores.');
  }

  const people = unit.occupancies.filter((o) => !o.endsOn);

  return (
    <div className="space-y-6">
      <div aria-live="polite">{notice && <Alert kind="success">{notice}</Alert>}</div>

      <HouseholdPanel unitId={unit.id} initial={initialHousehold} mode="resident" canEdit={canWrite} patchPath={`${base}/household`} />

      <section aria-labelledby="moradores" className="space-y-3 rounded-xl bg-surface p-4 sm:p-6">
        <h2 id="moradores" className="text-lg font-semibold">
          Moradores <span className="text-sm font-normal text-ink-muted">({people.length})</span>
        </h2>
        {people.length === 0 ? (
          <p className="text-sm text-ink-muted">Nenhum morador vinculado. Peça à administração para cadastrar ou convidar os moradores da {unitLabel.toLowerCase()}.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/20">
            {people.map((o) => (
              <li key={o.id} className="py-2 text-sm">
                <span className="font-medium">{o.person.fullName}</span>
                <span className="text-ink-muted">
                  {' '}
                  · {OCCUPANCY_LABELS[o.relation]}
                  {!o.isResident && ' (não mora aqui)'}
                  {o.isFinancialResponsible && ' · responsável financeiro'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Items
        id="veiculos"
        title="Veículos"
        count={unit.vehicles.length}
        empty="Nenhum veículo cadastrado."
        canWrite={canWrite}
        addLabel="Adicionar veículo"
        onAdd={() => open({ kind: 'vehicle' })}
      >
        {unit.vehicles.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <span className="font-medium">{plateFmt(v.plate)}</span> · {VEHICLE_KIND_LABELS[v.kind]}
              {[v.brand, v.model, v.color].filter(Boolean).length > 0 && <span className="text-ink-muted"> · {[v.brand, v.model, v.color].filter(Boolean).join(' ')}</span>}
            </span>
            {canWrite && (
              <span className="flex gap-1">
                <button type="button" className="min-h-11 px-2 underline" onClick={() => open({ kind: 'vehicle', item: v })}>
                  Editar
                </button>
                <button type="button" className="min-h-11 px-2 text-danger underline" onClick={() => open({ kind: 'end', type: 'vehicles', id: v.id, label: plateFmt(v.plate) })}>
                  Remover
                </button>
              </span>
            )}
          </li>
        ))}
      </Items>

      <Items id="pets" title="Pets" count={unit.pets.length} empty="Nenhum pet cadastrado." canWrite={canWrite} addLabel="Adicionar pet" onAdd={() => open({ kind: 'pet' })}>
        {unit.pets.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <span className="font-medium">{p.name}</span> · {PET_SPECIES_LABELS[p.species]}
              {p.size && ` · ${PET_SIZE_LABELS[p.size]}`}
              {p.breed && <span className="text-ink-muted"> · {p.breed}</span>}
            </span>
            {canWrite && (
              <span className="flex gap-1">
                <button type="button" className="min-h-11 px-2 underline" onClick={() => open({ kind: 'pet', item: p })}>
                  Editar
                </button>
                <button type="button" className="min-h-11 px-2 text-danger underline" onClick={() => open({ kind: 'end', type: 'pets', id: p.id, label: p.name })}>
                  Remover
                </button>
              </span>
            )}
          </li>
        ))}
      </Items>

      <Items
        id="colaboradores"
        title="Colaboradores da unidade"
        count={staff.filter((s) => s.accessState !== 'ended').length}
        empty="Empregada, diarista, babá ou cuidador cadastrados aparecem aqui."
        canWrite={canWrite}
        addLabel="Cadastrar colaborador"
        onAdd={() => open({ kind: 'staff' })}
      >
        {staff
          .filter((s) => s.accessState !== 'ended')
          .map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>
                <span className="font-medium">{s.fullName}</span> <AccessBadge state={s.accessState} />
                <span className="block text-ink-muted">{STAFF_FUNCTION_LABELS[s.function]}</span>
              </span>
              {canWrite &&
                (s.accessState === 'suspended' ? (
                  <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void reactivate(s)}>
                    Reativar acesso
                  </button>
                ) : (
                  <button type="button" className={`${buttonSecondary} min-h-12 border-danger/40 px-5 text-base font-semibold text-danger`} disabled={busy} onClick={() => void suspendNow(s)}>
                    Suspender acesso agora
                  </button>
                ))}
            </li>
          ))}
      </Items>

      <section aria-labelledby="perfil" className="space-y-3 rounded-xl bg-surface p-4 sm:p-6">
        <h2 id="perfil" className="text-lg font-semibold">
          Meus dados
        </h2>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-medium" id="optin-rotulo">
              Mostrar meu contato no diretório
            </p>
            <p className="text-sm text-ink-muted" id="optin-dica">
              Telefone e e-mail só aparecem para os outros moradores se você ligar esta opção.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={optIn}
            aria-labelledby="optin-rotulo"
            aria-describedby="optin-dica"
            disabled={!canWrite || !profile.personId}
            onClick={() => void toggleOptIn()}
            className={`relative h-8 w-14 shrink-0 rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${optIn ? 'border-primary bg-primary' : 'border-ink-muted/40 bg-ink-muted/20'}`}
          >
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${optIn ? 'left-7' : 'left-0.5'}`} aria-hidden />
            <span className="sr-only">{optIn ? 'Ligado' : 'Desligado'}</span>
          </button>
        </div>
        {!profile.personId && <p className="text-sm text-ink-muted">Seu cadastro de morador ainda não foi vinculado à sua conta. Fale com a administração.</p>}
      </section>

      {modal?.kind === 'vehicle' && (
        <Dialog open title={modal.item ? 'Editar veículo' : 'Novo veículo'} onClose={() => setModal(null)}>
          <form onSubmit={onVehicle} noValidate className="space-y-4">
            {banner && <Alert kind="error">{banner}</Alert>}
            <SelectField label="Tipo" name="kind" defaultValue={modal.item?.kind ?? 'car'} error={errors.kind}>
              {VEHICLE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {VEHICLE_KIND_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <Field label="Placa" name="plate" defaultValue={modal.item?.plate ?? ''} error={errors.plate} hint="Antiga (ABC-1234) ou Mercosul (ABC1D23). Bicicleta não precisa." />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Marca" name="brand" defaultValue={modal.item?.brand ?? ''} error={errors.brand} />
              <Field label="Modelo" name="model" defaultValue={modal.item?.model ?? ''} error={errors.model} />
            </div>
            <Field label="Cor" name="color" defaultValue={modal.item?.color ?? ''} error={errors.color} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'pet' && (
        <Dialog open title={modal.item ? 'Editar pet' : 'Novo pet'} onClose={() => setModal(null)}>
          <form onSubmit={onPet} noValidate className="space-y-4">
            {banner && <Alert kind="error">{banner}</Alert>}
            <Field label="Nome" name="name" defaultValue={modal.item?.name ?? ''} error={errors.name} />
            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Espécie" name="species" defaultValue={modal.item?.species ?? 'dog'} error={errors.species}>
                {PET_SPECIES.map((s) => (
                  <option key={s} value={s}>
                    {PET_SPECIES_LABELS[s]}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Porte" name="size" defaultValue={modal.item?.size ?? ''} error={errors.size}>
                <option value="">Não informado</option>
                {PET_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {PET_SIZE_LABELS[s]}
                  </option>
                ))}
              </SelectField>
            </div>
            <Field label="Raça (opcional)" name="breed" defaultValue={modal.item?.breed ?? ''} error={errors.breed} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'end' && (
        <Dialog open title={`Remover ${modal.label}`} onClose={() => setModal(null)}>
          <form onSubmit={onEnd} noValidate className="space-y-4">
            {banner && <Alert kind="error">{banner}</Alert>}
            <p className="text-sm">O item sai do cadastro ativo e fica no histórico.</p>
            <div>
              <label htmlFor="motivo-item" className="mb-1 block text-sm font-medium">
                Motivo
              </label>
              <input id="motivo-item" name="reason" className={`${inputClass} ${errors.reason ? 'border-danger' : 'border-ink-muted/30'}`} aria-invalid={Boolean(errors.reason)} />
              {errors.reason && <p className="mt-1 text-sm text-danger">{errors.reason}</p>}
            </div>
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full bg-danger hover:bg-danger/90`}>
              Remover
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'staff' && (
        <Dialog open title="Novo colaborador da unidade" onClose={() => setModal(null)}>
          <form onSubmit={onStaff} noValidate className="space-y-4">
            {banner && <Alert kind="error">{banner}</Alert>}
            <Field label="Nome completo" name="fullName" error={errors.fullName} />
            <Field label="Telefone (opcional)" name="phone" inputMode="tel" error={errors.phone} />
            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Função" name="function" defaultValue="housekeeper" error={errors.function}>
                {UNIT_STAFF_FUNCTIONS.map((f) => (
                  <option key={f} value={f}>
                    {STAFF_FUNCTION_LABELS[f]}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Contratação" name="employmentType" defaultValue="freelancer" error={errors.employmentType}>
                {UNIT_EMPLOYMENT.map((t) => (
                  <option key={t} value={t}>
                    {EMPLOYMENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </SelectField>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Dias e horários de entrada</legend>
              <WindowEditor value={windows} onChange={setWindows} error={errors.accessWindows} />
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Início" name="validFrom" type="date" defaultValue={todayLocal()} error={errors.validFrom} />
              <Field label="Fim (opcional)" name="validTo" type="date" error={errors.validTo} />
            </div>
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Cadastrar
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

function Items({
  id,
  title,
  count,
  empty,
  canWrite,
  addLabel,
  onAdd,
  children,
}: {
  id: string;
  title: string;
  count: number;
  empty: string;
  canWrite: boolean;
  addLabel: string;
  onAdd: () => void;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-xl bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title} <span className="text-sm font-normal text-ink-muted">({count})</span>
        </h2>
        {canWrite && (
          <button type="button" className={buttonSecondary} onClick={onAdd}>
            {addLabel}
          </button>
        )}
      </div>
      {count === 0 ? <p className="text-sm text-ink-muted">{empty}</p> : <ul className="divide-y divide-ink-muted/20">{children}</ul>}
    </section>
  );
}
