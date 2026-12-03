'use client';

import { FIELD_ACTIONS, type AssignedWorkOrder, type FieldAction } from '@s3c/contracts';

/**
 * Armazenamento do app de campo no aparelho (IndexedDB): última lista e detalhes lidos, fila de ações feitas sem sinal
 * e ações recusadas ao reenviar. Nunca guarda token nem senha (a sessão fica no cookie do servidor).
 * Tudo some ao sair (clearAll) e o cache vence em 24 h. Outro usuário no mesmo aparelho zera tudo (ownerKey).
 */

const DB = 's3c-campo';
const CACHE_TTL_MS = 24 * 3_600_000;
export interface QueuedAction { id?: number; key: string; woId: string; woTitle: string; action: FieldAction; body: Record<string, unknown>; at: string }
export interface RejectedAction extends QueuedAction { error: string; rejectedAt: string }

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('cache', { keyPath: 'key' });
      db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('rejected', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r ? (r.result as T) : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// ---------- notificação de mudanças ----------
const listeners = new Set<() => void>();
export const onChange = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn); };
const emit = () => listeners.forEach((f) => f());

// ---------- dono do aparelho ----------
export async function claimOwner(ownerKey: string): Promise<void> {
  const cur = (await tx<{ key: string; value: string }>('meta', 'readonly', (s) => s.get('owner')))?.value;
  if (cur && cur !== ownerKey) await clearAll();
  await tx('meta', 'readwrite', (s) => s.put({ key: 'owner', value: ownerKey }));
}
let sealed = false;
/** `seal` = saída do app: depois disso nada mais é gravado nesta página (evita regravar o cache durante o logout). */
export async function clearAll(seal = false): Promise<void> {
  if (seal) sealed = true;
  try {
    for (const s of ['cache', 'queue', 'rejected', 'meta']) await tx(s, 'readwrite', (st) => st.clear());
    if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('s3c-campo')) await caches.delete(k);
    navigator.serviceWorker?.controller?.postMessage({ type: 'clear' });
  } catch { /* sem armazenamento: nada a limpar */ }
  if (!seal) emit();
}

// ---------- cache de leitura ----------
export async function putCache<T>(key: string, data: T): Promise<void> {
  if (sealed) return;
  await tx('cache', 'readwrite', (s) => s.put({ key, at: Date.now(), data })).catch(() => {});
}
export async function getCache<T>(key: string): Promise<{ data: T; at: number } | null> {
  const r = await tx<{ at: number; data: T }>('cache', 'readonly', (s) => s.get(key)).catch(() => undefined);
  return r && Date.now() - r.at <= CACHE_TTL_MS ? { data: r.data, at: r.at } : null;
}

// ---------- fila ----------
export async function pending(): Promise<QueuedAction[]> {
  return ((await tx<QueuedAction[]>('queue', 'readonly', (s) => s.getAll()).catch(() => [])) ?? []).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}
export async function rejected(): Promise<RejectedAction[]> {
  return (await tx<RejectedAction[]>('rejected', 'readonly', (s) => s.getAll()).catch(() => [])) ?? [];
}
export async function dismissRejected(id: number): Promise<void> {
  await tx('rejected', 'readwrite', (s) => s.delete(id));
  emit();
}

async function rawPost(path: string, body: unknown, key: string): Promise<{ status: number; message: string | null; code?: string }> {
  const res = await fetch(`/api/bff/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body ?? {}) });
  if (res.ok) return { status: res.status, message: null };
  const j = (await res.json().catch(() => null)) as { message?: string; fields?: Record<string, string>; code?: string } | null;
  return { status: res.status, message: (j?.fields ? Object.values(j.fields).join('. ') : j?.message) ?? 'Não foi possível concluir', code: j?.code };
}

export type SendResult = { sent: true } | { sent: false; queued: true } | { sent: false; queued: false; status: number; message: string };

/**
 * Envia uma ação. Sem rede (falha de conexão), guarda na fila e devolve "queued"; o envio sai depois, com a mesma
 * chave de idempotência, então nunca duplica. Erro do servidor (400/404/409) NÃO vai para a fila: volta para a tela.
 */
export async function send(w: Pick<AssignedWorkOrder, 'id' | 'title'>, action: FieldAction, body: Record<string, unknown> = {}): Promise<SendResult> {
  if (!FIELD_ACTIONS.includes(action)) throw new Error('ação inválida');
  const at = new Date().toISOString();
  const key = crypto.randomUUID();
  const payload = action === 'arrive' || action === 'leave' ? { ...body, at } : body;
  try {
    const r = await rawPost(`maintenance/assigned/${w.id}/${action}`, payload, key);
    if (r.status < 300) { emit(); return { sent: true }; }
    if (r.status === 401) { window.location.href = `/login?erro=sessao&returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`; return { sent: false, queued: false, status: 401, message: 'Sessão expirada' }; }
    if (r.status >= 500) throw new TypeError('servidor indisponível'); // tratar como sem conexão: guarda e tenta depois
    return { sent: false, queued: false, status: r.status, message: r.message ?? 'Não foi possível concluir' };
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    await tx('queue', 'readwrite', (s) => s.add({ key, woId: w.id, woTitle: w.title, action, body: payload, at } satisfies QueuedAction));
    emit();
    return { sent: false, queued: true };
  }
}

let flushing = false;
/** Reenvia a fila em ordem. Para no primeiro problema de conexão. Devolve quantas saíram. */
export async function flush(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const q of await pending()) {
      let r: { status: number; message: string | null; code?: string };
      try {
        r = await rawPost(`maintenance/assigned/${q.woId}/${q.action}`, q.body, q.key);
      } catch {
        break; // sem conexão: tenta de novo depois
      }
      if (r.status === 401 || r.status === 403 || r.status >= 500) break; // sessão ou servidor: mantém na fila
      const { id: _id, ...rest } = q;
      // Primeiro registra a recusa, depois tira da fila: nada se perde se o aparelho falhar no meio.
      if (r.status >= 300) await tx('rejected', 'readwrite', (s) => s.add({ ...rest, error: r.message ?? 'Recusada pelo servidor', rejectedAt: new Date().toISOString() }));
      else sent++;
      await tx('queue', 'readwrite', (s) => s.delete(q.id!));
    }
  } finally {
    flushing = false;
    emit();
  }
  return sent;
}
