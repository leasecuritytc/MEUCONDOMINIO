'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { TICKET_CATEGORIES, TICKET_TYPES, TICKET_TYPE_HINTS, TICKET_TYPE_LABELS, ticketInputSchema, type TicketType, type UnitOption } from '@s3c/contracts';
import { Alert, Checkbox, Field, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate, type FieldErrors } from '@/lib/form';

/** Abrir chamado (T4.1). Reclamação contra unidade: escolhe a unidade; a identidade fica só com a gestão. */
export function TicketForm({ canNeighbor }: { canNeighbor: boolean }) {
  const router = useRouter();
  const types = TICKET_TYPES.filter((t) => t !== 'complaint_neighbor' || canNeighbor);
  const [type, setType] = useState<TicketType>('incident');
  const [category, setCategory] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [options, setOptions] = useState<UnitOption[] | null>(null);
  const [unit, setUnit] = useState<UnitOption | null>(null);
  const [anonymous, setAnonymous] = useState(false);

  async function search() {
    const r = await bff<UnitOption[]>('GET', `tickets/units?q=${encodeURIComponent(q)}`);
    setOptions(r.ok ? r.data : []);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const when = String(f.get('occurredAt') ?? '');
    const v = validate(ticketInputSchema, {
      type,
      category,
      title: f.get('title'),
      description: f.get('description'),
      respondentUnitId: type === 'complaint_neighbor' ? (unit?.id ?? null) : null,
      occurredAt: when ? new Date(when).toISOString() : null,
      anonymous: type === 'suggestion' && anonymous,
    });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    const r = await bff<{ id: string; protocol: number }>('POST', 'tickets', v.data);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      return setBanner(r.error.message);
    }
    router.push(`/chamados/${r.data.id}?novo=${r.data.protocol}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {banner && <Alert kind="error">{banner}</Alert>}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">O que você quer registrar?</legend>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
          {types.map((t) => (
            <label key={t} className={`flex min-h-[44px] cursor-pointer flex-col rounded-lg border p-3 focus-within:ring-2 focus-within:ring-accent ${type === t ? 'border-primary bg-primary/10' : 'border-ink-muted/30'}`}>
              <span className="flex items-center gap-2 text-sm font-semibold">
                <input type="radio" name="type" value={t} checked={type === t} onChange={() => (setType(t), setCategory(''), setUnit(null))} className="accent-primary" />
                {TICKET_TYPE_LABELS[t]}
              </span>
              <span className="ml-6 text-xs text-ink-muted">{TICKET_TYPE_HINTS[t]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <SelectField name="category" label="Categoria" value={category} onChange={(e) => setCategory(e.target.value)} error={errors.category}>
        <option value="">Escolha…</option>
        {TICKET_CATEGORIES[type].map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </SelectField>

      {type === 'complaint_neighbor' && (
        <fieldset className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <legend className="px-1 font-semibold">Unidade reclamada</legend>
          <p className="text-sm text-ink-muted">Só a administração saberá que foi você. A unidade reclamada não vê o seu nome.</p>
          {unit ? (
            <p className="flex items-center justify-between gap-3 rounded-lg bg-primary/10 p-3 text-sm font-medium">
              {unit.label}
              <button type="button" className={buttonSecondary} onClick={() => setUnit(null)}>
                Trocar
              </button>
            </p>
          ) : (
            <>
              <div className="flex gap-2">
                <input aria-label="Buscar unidade (número ou bloco)" placeholder="Número ou bloco" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), search())} className={inputClass} />
                <button type="button" className={buttonSecondary} onClick={search}>
                  Buscar
                </button>
              </div>
              {options && (
                <ul aria-live="polite" className="divide-y divide-ink-muted/15 rounded-lg border border-ink-muted/20">
                  {options.length === 0 && <li className="p-3 text-sm text-ink-muted">Nenhuma unidade encontrada.</li>}
                  {options.map((o) => (
                    <li key={o.id}>
                      <button type="button" className="min-h-[44px] w-full px-3 text-left text-sm hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setUnit(o)}>
                        {o.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {errors.respondentUnitId && <p role="alert" className="text-sm text-danger">{errors.respondentUnitId}</p>}
          <Field type="datetime-local" name="occurredAt" label="Quando aconteceu" error={errors.occurredAt} />
        </fieldset>
      )}

      <Field name="title" label="Resumo" maxLength={120} error={errors.title} />
      <div>
        <label htmlFor="description" className="mb-1 block text-sm font-medium">
          Descreva o que aconteceu
        </label>
        <textarea id="description" name="description" rows={6} aria-invalid={Boolean(errors.description)} className={`${inputClass} h-auto py-3 ${errors.description ? 'border-danger' : 'border-ink-muted/30'}`} />
        {errors.description && (
          <p role="alert" className="text-sm text-danger">
            {errors.description}
          </p>
        )}
      </div>
      {type === 'suggestion' && <Checkbox label="Enviar sem meu nome (nem a administração verá quem enviou)" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />}
      <button type="submit" disabled={busy} className={buttonPrimary}>
        {busy ? 'Enviando…' : 'Enviar'}
      </button>
    </form>
  );
}
