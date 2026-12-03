'use client';

import { WEEKDAY_LABELS, WEEKDAY_SHORT, describeWindow, type AccessWindow } from '@s3c/contracts';
import { buttonSecondary, inputClass } from '@/components/ui/field';

export const DEFAULT_WINDOW: AccessWindow = { weekdays: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '17:00' };

/**
 * Editor de janelas de acesso: chips de dia (aria-pressed) + horário de início e fim.
 * Fim antes do início significa turno que vira a noite.
 */
export function WindowEditor({ value, onChange, error }: { value: AccessWindow[]; onChange: (v: AccessWindow[]) => void; error?: string }) {
  const set = (i: number, patch: Partial<AccessWindow>) => onChange(value.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  const toggle = (i: number, d: number) => {
    const days = value[i]!.weekdays;
    set(i, { weekdays: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b) });
  };
  return (
    <div className="space-y-3">
      {value.map((w, i) => (
        <div key={i} className="space-y-3 rounded-lg border border-ink-muted/30 p-3" role="group" aria-label={`Janela ${i + 1}`}>
          <div className="flex flex-wrap gap-2">
            {WEEKDAY_SHORT.map((label, d) => {
              const on = w.weekdays.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={WEEKDAY_LABELS[d]}
                  onClick={() => toggle(i, d)}
                  className={`h-11 min-w-11 rounded-lg border px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-primary bg-primary text-white' : 'border-ink-muted/30 text-ink'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">
              Início
              <input type="time" value={w.startTime} onChange={(e) => set(i, { startTime: e.target.value })} className={`${inputClass} mt-1 border-ink-muted/30`} required />
            </label>
            <label className="text-sm font-medium">
              Fim
              <input type="time" value={w.endTime} onChange={(e) => set(i, { endTime: e.target.value })} className={`${inputClass} mt-1 border-ink-muted/30`} required />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-ink-muted" aria-live="polite">
              {w.weekdays.length && w.startTime && w.endTime ? describeWindow(w) : 'Escolha os dias e o horário'}
            </p>
            {value.length > 1 && (
              <button type="button" className="min-h-11 px-2 text-sm text-danger underline" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                Remover janela
              </button>
            )}
          </div>
        </div>
      ))}
      {error && <p className="text-sm text-danger">{error}</p>}
      {value.length < 14 && (
        <button type="button" className={buttonSecondary} onClick={() => onChange([...value, { ...DEFAULT_WINDOW, weekdays: [6] }])}>
          Adicionar janela
        </button>
      )}
    </div>
  );
}
