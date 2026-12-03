'use client';

import { useCallback, useEffect, useState } from 'react';
import { applyFieldAction, type AssignedWorkOrder } from '@s3c/contracts';
import { bff } from '@/lib/client-api';
import { getCache, onChange, pending, putCache, type QueuedAction } from '@/lib/field/store';

/** Lê da API; sem conexão, usa o que ficou guardado (até 24 h) e avisa a hora. Aplica por cima o que está na fila. */
export function useAssigned<T extends AssignedWorkOrder | AssignedWorkOrder[]>(path: string, cacheKey: string) {
  const [base, setBase] = useState<T | null>(null);
  const [queue, setQueue] = useState<QueuedAction[]>([]);
  const [stale, setStale] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await bff<T>('GET', path);
      if (r.ok) {
        setBase(r.data); setStale(null); setError(null); void putCache(cacheKey, r.data);
        // Lista aberta com sinal: guarda também o detalhe de cada OS (observações e visitas) para abrir sem sinal.
        if (Array.isArray(r.data)) void (async () => { for (const w of (r.data as AssignedWorkOrder[]).slice(0, 30)) { try { const d = await bff<AssignedWorkOrder>('GET', `maintenance/assigned/${w.id}`); if (d.ok) await putCache(`wo:${w.id}`, d.data); } catch { return; } } })();
        return;
      }
      setError(r.status === 404 ? 'Esta ordem de serviço não está mais atribuída a você.' : r.error.message);
    } catch {
      let c = await getCache<T>(cacheKey);
      if (!c && cacheKey.startsWith('wo:')) {
        // Detalhe nunca aberto: usa o que a lista guardou dessa OS.
        const l = await getCache<AssignedWorkOrder[]>('list');
        const one = l?.data.find((w) => `wo:${w.id}` === cacheKey);
        if (l && one) c = { data: one as T, at: l.at };
      }
      if (c) { setBase(c.data); setStale(c.at); setError(null); } else setError('Sem conexão e sem dados guardados. Abra o app com sinal ao menos uma vez.');
    }
  }, [path, cacheKey]);

  useEffect(() => {
    void load();
    const refresh = async () => setQueue(await pending());
    void refresh();
    const off = onChange(() => { void refresh(); void load(); });
    const on = () => void load();
    window.addEventListener('online', on);
    return () => { off(); window.removeEventListener('online', on); };
  }, [load]);

  const apply = (w: AssignedWorkOrder) => queue.filter((q) => q.woId === w.id).reduce((acc, q) => applyFieldAction(acc, q.action, q.body, q.at), w);
  const data = base === null ? null : ((Array.isArray(base) ? base.map(apply) : apply(base as AssignedWorkOrder)) as T);
  return { data, queue, stale, error, reload: load };
}
