'use client';

import { useState, type FormEvent } from 'react';
import { MAX_DECLARED_RESIDENTS, OCCUPANCY_STATUSES, OCCUPANCY_STATUS_LABELS, effectiveDeclared, householdInputSchema, type HouseholdView, type OccupancyStatus } from '@s3c/contracts';
import { Alert, SelectField, buttonPrimary, buttonSecondary, inputClass } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { validate } from '@/lib/form';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : null);

/**
 * Composição do lar (E2.6): situação da unidade, cadastrados × declarados e recadastramento.
 * A gestão pede o recadastramento; o titular declara e confirma que está tudo em dia.
 */
export function HouseholdPanel({
  unitId,
  initial,
  mode,
  canEdit,
  patchPath,
  onChanged,
}: {
  unitId: string;
  initial: HouseholdView;
  mode: 'management' | 'resident';
  canEdit: boolean;
  patchPath: string;
  onChanged?: () => void;
}) {
  const [h, setH] = useState(initial);
  const [status, setStatus] = useState<OccupancyStatus | ''>(initial.occupancyStatus ?? '');
  const [declared, setDeclared] = useState<string>(initial.declaredCount === null ? '' : String(initial.declaredCount));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const effective = effectiveDeclared(declared === '' ? null : Number(declared), h.registeredCount);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(null);
    const v = validate(householdInputSchema, { occupancyStatus: status || null, declaredCount: declared === '' ? null : Number(declared) });
    if (!v.ok) return setFieldError(v.errors.declaredCount ?? v.errors.occupancyStatus ?? 'Confira os dados');
    setBusy(true);
    const r = await bff<HouseholdView>('PATCH', patchPath, v.data);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setH(r.data);
    setDeclared(r.data.declaredCount === null ? '' : String(r.data.declaredCount));
    const corrected = v.data.declaredCount !== null && v.data.declaredCount !== undefined && r.data.declaredCount !== v.data.declaredCount;
    setNotice(corrected ? `Salvo. A quantidade foi ajustada para ${r.data.declaredCount}, porque ${r.data.registeredCount === 1 ? 'há 1 pessoa cadastrada' : `há ${r.data.registeredCount} pessoas cadastradas`}.` : 'Composição do lar salva.');
    onChanged?.();
  }

  async function onReview() {
    setBusy(true);
    setError(null);
    const r = await bff('POST', mode === 'management' ? `registry/units/${unitId}/review-request` : `me/units/${unitId}/confirm-review`);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setNotice(mode === 'management' ? 'Recadastramento solicitado ao titular.' : 'Obrigado! Dados confirmados como atualizados.');
    setH({ ...h, reviewRequestedAt: mode === 'management' ? new Date().toISOString() : null, lastReviewAt: mode === 'management' ? h.lastReviewAt : new Date().toISOString(), stale: false });
    onChanged?.();
  }

  return (
    <section aria-labelledby="lar" className="space-y-4 rounded-xl bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="lar" className="text-lg font-semibold">
          Composição do lar
        </h2>
        {h.stale && <span className="rounded border border-warning/50 px-2 py-0.5 text-xs font-medium text-warning">Cadastro desatualizado (mais de 12 meses)</span>}
      </div>
      {notice && <Alert kind="success">{notice}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {mode === 'resident' && h.reviewRequestedAt && <Alert kind="info">A administração pediu a confirmação dos dados desta unidade. Confira moradores, veículos e pets e confirme abaixo.</Alert>}

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-ink-muted">Cadastrados como moradores</dt>
          <dd className="text-2xl font-semibold">{h.registeredCount}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">Declarados pelo titular</dt>
          <dd className="text-2xl font-semibold">{effective}</dd>
        </div>
      </dl>

      <form onSubmit={onSave} noValidate className="space-y-4">
        <SelectField label="Situação da unidade" value={status} disabled={!canEdit} onChange={(e) => setStatus(e.target.value as OccupancyStatus | '')}>
          <option value="">Não informada</option>
          {OCCUPANCY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {OCCUPANCY_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
        <div>
          <label htmlFor="declarados" className="mb-1 block text-sm font-medium">
            Quantas pessoas moram aqui (inclusive quem não tem cadastro)
          </label>
          <input
            id="declarados"
            type="number"
            inputMode="numeric"
            min={h.registeredCount}
            max={MAX_DECLARED_RESIDENTS}
            value={declared}
            disabled={!canEdit}
            onChange={(e) => setDeclared(e.target.value)}
            aria-describedby="declarados-dica"
            aria-invalid={Boolean(fieldError)}
            className={`${inputClass} max-w-40 ${fieldError ? 'border-danger' : 'border-ink-muted/30'}`}
          />
          <p id="declarados-dica" className="mt-1 text-sm text-ink-muted">
            Não pode ser menor que {h.registeredCount} (pessoas já cadastradas). Crianças e idosos sem login contam aqui.
          </p>
          {fieldError && <p className="mt-1 text-sm text-danger">{fieldError}</p>}
        </div>
        {canEdit && (
          <button type="submit" className={buttonPrimary} disabled={busy}>
            Salvar composição
          </button>
        )}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-muted/20 pt-3 text-sm">
        <p className="text-ink-muted">
          {h.lastReviewAt ? `Última confirmação: ${fmt(h.lastReviewAt)}` : 'Ainda não confirmada'}
          {h.reviewRequestedAt ? ` · pedido em ${fmt(h.reviewRequestedAt)}` : ''}
        </p>
        {mode === 'management' ? (
          canEdit && (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={onReview}>
              Solicitar recadastramento
            </button>
          )
        ) : (
          canEdit && (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={onReview}>
              Confirmar que está tudo em dia
            </button>
          )
        )}
      </div>
    </section>
  );
}
