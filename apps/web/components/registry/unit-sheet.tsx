'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  OCCUPANCY_LABELS,
  OCCUPANCY_RELATIONS,
  PET_SIZES,
  PET_SIZE_LABELS,
  PET_SPECIES,
  PET_SPECIES_LABELS,
  UNIT_KINDS,
  UNIT_KIND_LABELS,
  VEHICLE_KINDS,
  VEHICLE_KIND_LABELS,
  endRecordSchema,
  occupancyInputSchema,
  personInputSchema,
  petInputSchema,
  unitInputSchema,
  vehicleInputSchema,
  type HouseholdView,
  type OccupancyView,
  type PersonSummary,
  type PetView,
  type StructureNode,
  type UnitDetail,
  type VehicleView,
} from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { intOrUndef, strOrUndef, validate, type FieldErrors } from '@/lib/form';
import { HouseholdPanel } from '@/components/household/household-panel';
import { flattenStructures } from './labels';

type Modal =
  | { kind: 'unit' }
  | { kind: 'endUnit' }
  | { kind: 'occupancy' }
  | { kind: 'person'; person: PersonSummary }
  | { kind: 'endOccupancy'; occ: OccupancyView }
  | { kind: 'vehicle'; vehicle?: VehicleView }
  | { kind: 'endVehicle'; vehicle: VehicleView }
  | { kind: 'pet'; pet?: PetView }
  | { kind: 'endPet'; pet: PetView }
  | null;

const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');
const plateFmt = (p: string | null) => (p ? (/^[A-Z]{3}\d{4}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p) : 'sem placa');

/** Ficha da unidade (E2.2/E2.3): dados, moradores e vínculos, veículos e pets. */
export function UnitSheet({
  initial,
  structures,
  canWriteUnit,
  canWritePeople,
  household,
}: {
  initial: UnitDetail;
  structures: StructureNode[];
  canWriteUnit: boolean;
  canWritePeople: boolean;
  household?: HouseholdView | null;
}) {
  const [unit, setUnit] = useState(initial);
  const [modal, setModal] = useState<Modal>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const flat = useMemo(() => flattenStructures(structures), [structures]);
  const writable = unit.active;

  async function reload() {
    const r = await bff<UnitDetail>('GET', `registry/units/${unit.id}?historico=1`);
    if (r.ok) setUnit(r.data);
  }

  function open(m: Modal) {
    setErrors({});
    setBanner(null);
    setModal(m);
  }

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
    setStatus(done);
    await reload();
    return true;
  }

  const active = unit.occupancies.filter((o) => !o.endsOn);
  const history = unit.occupancies.filter((o) => o.endsOn);
  const people = active.map((o) => o.person);

  return (
    <div className="space-y-6">
      <div aria-live="polite">{status && <Alert kind="success">{status}</Alert>}</div>
      {!unit.active && <Alert kind="info">Unidade encerrada{unit.endReason ? `: ${unit.endReason}` : ''}. Os dados ficam só para consulta.</Alert>}

      <section aria-labelledby="dados" className="rounded-xl bg-surface p-4 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="dados" className="text-lg font-semibold">
            Dados da unidade
          </h2>
          {canWriteUnit && writable && (
            <div className="flex gap-2">
              <button type="button" className={buttonSecondary} onClick={() => open({ kind: 'unit' })}>
                Editar
              </button>
              <button type="button" className={buttonSecondary} onClick={() => open({ kind: 'endUnit' })}>
                Encerrar unidade
              </button>
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            ['Tipo', UNIT_KIND_LABELS[unit.kind]],
            ['Andar', unit.floor ?? '—'],
            ['Área', unit.areaM2 ? `${unit.areaM2.replace('.', ',')} m²` : '—'],
            ['Vagas', unit.parkingSpots],
          ].map(([k, v]) => (
            <div key={String(k)}>
              <dt className="text-ink-muted">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {household && <HouseholdPanel unitId={unit.id} initial={household} mode="management" canEdit={canWritePeople && writable} patchPath={`registry/units/${unit.id}/household`} onChanged={() => void reload()} />}

      <section aria-labelledby="moradores" className="rounded-xl bg-surface p-4 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="moradores" className="text-lg font-semibold">
            Moradores e vínculos <span className="text-sm font-normal text-ink-muted">({active.length})</span>
          </h2>
          {canWritePeople && writable && (
            <button type="button" className={buttonPrimary} onClick={() => open({ kind: 'occupancy' })}>
              Adicionar pessoa
            </button>
          )}
        </div>
        {active.length === 0 ? (
          <p className="text-sm text-ink-muted">Nenhuma pessoa vinculada.</p>
        ) : (
          <ul className="divide-y divide-ink-muted/10">
            {active.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <div>
                  <p className="font-medium">
                    {o.person.fullName}
                    {o.isFinancialResponsible && <span className="ml-2 rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Responsável financeiro</span>}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {OCCUPANCY_LABELS[o.relation]}{!o.isResident && ' (não mora aqui)'} desde {fmtDate(o.startsOn)}
                    {o.person.cpfMasked ? ` · CPF ${o.person.cpfMasked}` : ''}
                    {o.person.hasLogin ? ' · tem acesso ao app' : ''}
                  </p>
                  {(o.person.email || o.person.phone) && <p className="text-sm text-ink-muted">{[o.person.email, o.person.phone].filter(Boolean).join(' · ')}</p>}
                </div>
                {canWritePeople && writable && (
                  <div className="flex flex-wrap gap-1">
                    {!o.isFinancialResponsible && (
                      <button
                        type="button"
                        className={buttonSecondary}
                        disabled={busy}
                        onClick={() => send('POST', `registry/occupancies/${o.id}/financial-responsible`, {}, `${o.person.fullName} agora é o responsável financeiro.`)}
                      >
                        Tornar responsável
                      </button>
                    )}
                    <button type="button" className={buttonSecondary} onClick={() => open({ kind: 'person', person: o.person })} aria-label={`Editar dados de ${o.person.fullName}`}>
                      Editar
                    </button>
                    <button type="button" className={buttonSecondary} onClick={() => open({ kind: 'endOccupancy', occ: o })} aria-label={`Encerrar vínculo de ${o.person.fullName}`}>
                      Encerrar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {history.length > 0 && (
          <div className="mt-3">
            <button type="button" className="min-h-[44px] text-sm font-medium text-primary hover:underline" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
              {showHistory ? 'Ocultar histórico' : `Ver histórico (${history.length})`}
            </button>
            {showHistory && (
              <ul className="mt-2 space-y-1 text-sm text-ink-muted">
                {history.map((o) => (
                  <li key={o.id}>
                    {o.person.fullName} · {OCCUPANCY_LABELS[o.relation]} de {fmtDate(o.startsOn)} a {fmtDate(o.endsOn!)} · {o.endReason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <ItemsSection
        title="Veículos"
        empty="Nenhum veículo."
        canWrite={canWritePeople && writable}
        onAdd={() => open({ kind: 'vehicle' })}
        items={unit.vehicles.map((v) => ({
          id: v.id,
          title: `${plateFmt(v.plate)} · ${VEHICLE_KIND_LABELS[v.kind]}`,
          detail: [v.brand, v.model, v.color].filter(Boolean).join(' · '),
          onEdit: () => open({ kind: 'vehicle', vehicle: v }),
          onEnd: () => open({ kind: 'endVehicle', vehicle: v }),
        }))}
      />
      <ItemsSection
        title="Pets"
        empty="Nenhum pet."
        canWrite={canWritePeople && writable}
        onAdd={() => open({ kind: 'pet' })}
        items={unit.pets.map((p) => ({
          id: p.id,
          title: `${p.name} · ${PET_SPECIES_LABELS[p.species]}`,
          detail: [p.breed, p.size ? PET_SIZE_LABELS[p.size] : null].filter(Boolean).join(' · '),
          onEdit: () => open({ kind: 'pet', pet: p }),
          onEnd: () => open({ kind: 'endPet', pet: p }),
        }))}
      />

      {modal?.kind === 'unit' && (
        <Dialog open title="Editar unidade" onClose={() => setModal(null)}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const v = validate(unitInputSchema, {
                structureId: strOrUndef(f.get('structureId')) ?? null,
                code: f.get('code'),
                kind: f.get('kind'),
                floor: intOrUndef(f.get('floor')) ?? null,
                areaM2: strOrUndef(f.get('areaM2')) ?? null,
                idealFraction: strOrUndef(f.get('idealFraction')) ?? null,
                parkingSpots: intOrUndef(f.get('parkingSpots')) ?? 0,
                notes: strOrUndef(f.get('notes')),
              });
              if (!v.ok) return setErrors(v.errors);
              void send('PATCH', `registry/units/${unit.id}`, v.data, 'Unidade atualizada.');
            }}
          >
            {banner && <Alert kind="error">{banner}</Alert>}
            <SelectField label="Local" name="structureId" defaultValue={unit.structureId ?? ''} error={errors.structureId}>
              <option value="">Sem local (raiz)</option>
              {flat.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </SelectField>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Identificação" name="code" defaultValue={unit.code} error={errors.code} />
              <SelectField label="Tipo" name="kind" defaultValue={unit.kind} error={errors.kind}>
                {UNIT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {UNIT_KIND_LABELS[k]}
                  </option>
                ))}
              </SelectField>
              <Field label="Andar" name="floor" type="number" defaultValue={unit.floor ?? ''} error={errors.floor} />
              <Field label="Área m²" name="areaM2" inputMode="decimal" defaultValue={unit.areaM2?.replace('.', ',') ?? ''} error={errors.areaM2} />
              <Field label="Fração ideal" name="idealFraction" inputMode="decimal" defaultValue={unit.idealFraction ?? ''} error={errors.idealFraction} hint="Ex.: 0,0125" />
              <Field label="Vagas" name="parkingSpots" type="number" min={0} defaultValue={unit.parkingSpots} error={errors.parkingSpots} />
            </div>
            <Field label="Observações" name="notes" defaultValue={unit.notes ?? ''} error={errors.notes} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'occupancy' && (
        <OccupancyDialog
          busy={busy}
          banner={banner}
          errors={errors}
          setErrors={setErrors}
          hasPayer={active.some((o) => o.isFinancialResponsible)}
          onClose={() => setModal(null)}
          onSubmit={(body) => send('POST', `registry/units/${unit.id}/occupancies`, body, 'Pessoa vinculada à unidade.')}
        />
      )}

      {modal?.kind === 'person' && (
        <Dialog open title={`Editar ${modal.person.fullName}`} onClose={() => setModal(null)}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const v = validate(personInputSchema, personFromForm(new FormData(e.currentTarget)));
              if (!v.ok) return setErrors(v.errors);
              void send('PATCH', `registry/people/${modal.person.id}`, v.data, 'Dados atualizados.');
            }}
          >
            {banner && <Alert kind="error">{banner}</Alert>}
            <PersonFields errors={errors} person={modal.person} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'vehicle' && (
        <Dialog open title={modal.vehicle ? 'Editar veículo' : 'Novo veículo'} onClose={() => setModal(null)}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const v = validate(vehicleInputSchema, {
                kind: f.get('kind'),
                plate: strOrUndef(f.get('plate')),
                brand: strOrUndef(f.get('brand')),
                model: strOrUndef(f.get('model')),
                color: strOrUndef(f.get('color')),
                personId: strOrUndef(f.get('personId')) ?? null,
              });
              if (!v.ok) return setErrors(v.errors);
              void (modal.vehicle
                ? send('PATCH', `registry/vehicles/${modal.vehicle.id}`, v.data, 'Veículo atualizado.')
                : send('POST', `registry/units/${unit.id}/vehicles`, v.data, 'Veículo cadastrado.'));
            }}
          >
            {banner && <Alert kind="error">{banner}</Alert>}
            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Tipo" name="kind" defaultValue={modal.vehicle?.kind ?? 'car'} error={errors.kind}>
                {VEHICLE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {VEHICLE_KIND_LABELS[k]}
                  </option>
                ))}
              </SelectField>
              <Field label="Placa" name="plate" defaultValue={modal.vehicle?.plate ?? ''} autoCapitalize="characters" error={errors.plate} />
              <Field label="Marca" name="brand" defaultValue={modal.vehicle?.brand ?? ''} error={errors.brand} />
              <Field label="Modelo" name="model" defaultValue={modal.vehicle?.model ?? ''} error={errors.model} />
              <Field label="Cor" name="color" defaultValue={modal.vehicle?.color ?? ''} error={errors.color} />
              <SelectField label="Condutor principal" name="personId" defaultValue={modal.vehicle?.personId ?? ''}>
                <option value="">Não informado</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </SelectField>
            </div>
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {modal?.kind === 'pet' && (
        <Dialog open title={modal.pet ? 'Editar pet' : 'Novo pet'} onClose={() => setModal(null)}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const v = validate(petInputSchema, { name: f.get('name'), species: f.get('species'), breed: strOrUndef(f.get('breed')), size: strOrUndef(f.get('size')), notes: strOrUndef(f.get('notes')) });
              if (!v.ok) return setErrors(v.errors);
              void (modal.pet ? send('PATCH', `registry/pets/${modal.pet.id}`, v.data, 'Pet atualizado.') : send('POST', `registry/units/${unit.id}/pets`, v.data, 'Pet cadastrado.'));
            }}
          >
            {banner && <Alert kind="error">{banner}</Alert>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nome" name="name" defaultValue={modal.pet?.name ?? ''} error={errors.name} />
              <SelectField label="Espécie" name="species" defaultValue={modal.pet?.species ?? 'dog'} error={errors.species}>
                {PET_SPECIES.map((k) => (
                  <option key={k} value={k}>
                    {PET_SPECIES_LABELS[k]}
                  </option>
                ))}
              </SelectField>
              <Field label="Raça" name="breed" defaultValue={modal.pet?.breed ?? ''} error={errors.breed} />
              <SelectField label="Porte" name="size" defaultValue={modal.pet?.size ?? ''}>
                <option value="">Não informado</option>
                {PET_SIZES.map((k) => (
                  <option key={k} value={k}>
                    {PET_SIZE_LABELS[k]}
                  </option>
                ))}
              </SelectField>
            </div>
            <Field label="Observações" name="notes" defaultValue={modal.pet?.notes ?? ''} error={errors.notes} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Salvar
            </button>
          </form>
        </Dialog>
      )}

      {(modal?.kind === 'endUnit' || modal?.kind === 'endOccupancy' || modal?.kind === 'endVehicle' || modal?.kind === 'endPet') && (
        <Dialog
          open
          title={
            modal.kind === 'endUnit'
              ? `Encerrar unidade ${unit.code}`
              : modal.kind === 'endOccupancy'
                ? `Encerrar vínculo de ${modal.occ.person.fullName}`
                : modal.kind === 'endVehicle'
                  ? `Encerrar veículo ${plateFmt(modal.vehicle.plate)}`
                  : `Encerrar pet ${modal.pet.name}`
          }
          onClose={() => setModal(null)}
        >
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const v = validate(endRecordSchema, { reason: f.get('reason'), endsOn: strOrUndef(f.get('endsOn')) });
              if (!v.ok) return setErrors(v.errors);
              const path =
                modal.kind === 'endUnit'
                  ? `registry/units/${unit.id}/end`
                  : modal.kind === 'endOccupancy'
                    ? `registry/occupancies/${modal.occ.id}/end`
                    : modal.kind === 'endVehicle'
                      ? `registry/vehicles/${modal.vehicle.id}/end`
                      : `registry/pets/${modal.pet.id}/end`;
              void send('POST', path, v.data, 'Registro encerrado. Ele continua no histórico.');
            }}
          >
            {banner && <Alert kind="error">{banner}</Alert>}
            <p className="text-sm">Nada é apagado: o registro sai da lista ativa e fica no histórico, com data e motivo.</p>
            {modal.kind === 'endOccupancy' && <Field label="Data de saída" name="endsOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} error={errors.endsOn} />}
            <Field label="Motivo" name="reason" placeholder={modal.kind === 'endOccupancy' ? 'Mudança, venda do imóvel…' : 'Vendido, mudou-se…'} error={errors.reason} />
            <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
              Encerrar
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

function ItemsSection({
  title,
  empty,
  canWrite,
  onAdd,
  items,
}: {
  title: string;
  empty: string;
  canWrite: boolean;
  onAdd: () => void;
  items: Array<{ id: string; title: string; detail: string; onEdit: () => void; onEnd: () => void }>;
}) {
  const id = `sec-${title}`;
  return (
    <section aria-labelledby={id} className="rounded-xl bg-surface p-4 sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title} <span className="text-sm font-normal text-ink-muted">({items.length})</span>
        </h2>
        {canWrite && (
          <button type="button" className={buttonSecondary} onClick={onAdd}>
            Adicionar
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-ink-muted/10">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="font-medium">{i.title}</p>
                {i.detail && <p className="text-sm text-ink-muted">{i.detail}</p>}
              </div>
              {canWrite && (
                <div className="flex gap-1">
                  <button type="button" className={buttonSecondary} onClick={i.onEdit} aria-label={`Editar ${i.title}`}>
                    Editar
                  </button>
                  <button type="button" className={buttonSecondary} onClick={i.onEnd} aria-label={`Encerrar ${i.title}`}>
                    Encerrar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function personFromForm(f: FormData) {
  return {
    fullName: f.get('fullName'),
    cpf: strOrUndef(f.get('cpf')),
    email: strOrUndef(f.get('email')),
    phone: strOrUndef(f.get('phone')),
    birthDate: strOrUndef(f.get('birthDate')),
  };
}

function PersonFields({ errors, person, prefix = '' }: { errors: FieldErrors; person?: PersonSummary; prefix?: string }) {
  const e = (k: string) => errors[`${prefix}${k}`];
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field className="col-span-2" label="Nome completo" name="fullName" defaultValue={person?.fullName ?? ''} error={e('fullName')} />
      <Field
        label="CPF (opcional)"
        name="cpf"
        inputMode="numeric"
        autoComplete="off"
        placeholder={person?.cpfMasked ?? ''}
        error={e('cpf')}
        hint={person?.cpfMasked ? 'Deixe vazio para manter o atual' : undefined}
      />
      <Field label="Nascimento (opcional)" name="birthDate" type="date" defaultValue={person?.birthDate ?? ''} error={e('birthDate')} />
      <Field label="E-mail (opcional)" name="email" type="email" defaultValue={person?.email ?? ''} error={e('email')} />
      <Field label="Telefone (opcional)" name="phone" inputMode="tel" defaultValue={person?.phone ?? ''} error={e('phone')} />
    </div>
  );
}

/** Vincular pessoa: busca quem já está cadastrado no condomínio ou cadastra uma nova. */
function OccupancyDialog({
  busy,
  banner,
  errors,
  setErrors,
  hasPayer,
  onClose,
  onSubmit,
}: {
  busy: boolean;
  banner: string | null;
  errors: FieldErrors;
  setErrors: (e: FieldErrors) => void;
  hasPayer: boolean;
  onClose: () => void;
  onSubmit: (body: unknown) => Promise<boolean>;
}) {
  const [who, setWho] = useState<'new' | 'existing'>('new');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonSummary[]>([]);
  const [picked, setPicked] = useState<PersonSummary | null>(null);

  async function search(e: FormEvent) {
    e.preventDefault();
    const r = await bff<PersonSummary[]>('GET', `registry/people?q=${encodeURIComponent(query)}`);
    if (r.ok) setResults(r.data);
  }

  return (
    <Dialog open title="Adicionar pessoa à unidade" onClose={onClose}>
      <fieldset className="mb-4 flex flex-wrap gap-4">
        <legend className="mb-2 text-sm font-medium">Pessoa</legend>
        {(
          [
            ['new', 'Cadastrar nova'],
            ['existing', 'Já cadastrada no condomínio'],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="radio" name="who" checked={who === v} onChange={() => setWho(v)} className="h-5 w-5 accent-primary" />
            {l}
          </label>
        ))}
      </fieldset>

      {who === 'existing' && (
        <form onSubmit={search} className="mb-4 flex gap-2" role="search">
          <label htmlFor="busca-pessoa" className="sr-only">
            Buscar por nome, e-mail ou CPF
          </label>
          <input id="busca-pessoa" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome, e-mail ou CPF" className={`${inputClass} border-ink-muted/30`} />
          <button type="submit" className={buttonSecondary}>
            Buscar
          </button>
        </form>
      )}
      {who === 'existing' && results.length > 0 && (
        <ul className="mb-4 max-h-48 divide-y divide-ink-muted/10 overflow-y-auto rounded-lg border border-ink-muted/20" aria-label="Resultados">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={picked?.id === p.id}
                onClick={() => setPicked(p)}
                className={`w-full p-3 text-left text-sm ${picked?.id === p.id ? 'bg-primary/10 font-semibold' : 'hover:bg-surface-muted'}`}
              >
                {p.fullName} {p.cpfMasked ? `· ${p.cpfMasked}` : ''}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const body = {
            relation: f.get('relation'),
            isFinancialResponsible: f.get('isFinancialResponsible') === 'on',
            isResident: f.get('isResident') === 'on',
            startsOn: strOrUndef(f.get('startsOn')),
            ...(who === 'existing' ? { personId: picked?.id } : { person: personFromForm(f) }),
          };
          const v = validate(occupancyInputSchema, body);
          if (!v.ok) return setErrors(v.errors);
          void onSubmit(v.data);
        }}
      >
        {banner && <Alert kind="error">{banner}</Alert>}
        {errors.personId && <Alert kind="error">{errors.personId}</Alert>}
        {who === 'new' && <PersonFields errors={errors} prefix="person." />}
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Vínculo" name="relation" defaultValue="owner" error={errors.relation}>
            {OCCUPANCY_RELATIONS.map((r) => (
              <option key={r} value={r}>
                {OCCUPANCY_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <Field label="Desde" name="startsOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} error={errors.startsOn} />
        </div>
        <Checkbox name="isResident" defaultChecked label="Mora na unidade (conta nos moradores)" />
        <Checkbox name="isFinancialResponsible" defaultChecked={!hasPayer} label={hasPayer ? 'Tornar responsável financeiro (substitui o atual)' : 'Responsável financeiro pela unidade'} />
        <button type="submit" disabled={busy} aria-busy={busy} className={`${buttonPrimary} w-full`}>
          {busy ? 'Salvando…' : 'Vincular'}
        </button>
      </form>
    </Dialog>
  );
}
