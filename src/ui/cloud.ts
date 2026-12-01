import type { Genome } from '../sim';

/**
 * The shared archive: a small server that keeps visitors' lifeforms after
 * they die, so a specimen can be opened by anyone and every world adds to one
 * common record. See server/app.py.
 *
 * The piece must work without it. If no address is configured, or the server
 * is asleep or down, every call here resolves to null and the caller carries
 * on with what it has locally.
 */
const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
export const cloudEnabled = API !== '';

export interface SharedSpecimen {
  id: number;
  createdAt: string | null;
  worldSeed: number;
  localId: number;
  family: string;
  genome: Genome;
  generation: number;
  lifespan: number;
  cause: 'starvation' | 'old-age';
  x: number;
  y: number;
  path: number[];
  descendants: number;
  influence: number;
  kinInfluence: number;
}

export interface SharedStats {
  specimens: number;
  descendants: number;
  strangersRewritten: number;
  worlds: number;
}

/** What a browser sends when one of its lifeforms has died. */
export type NewSpecimen = Omit<SharedSpecimen, 'id' | 'createdAt'>;

/** A free server sleeps when idle and can take most of a minute to wake. */
const WAKE_TIMEOUT_MS = 70_000;

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (!cloudEnabled) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), WAKE_TIMEOUT_MS);
  try {
    const response = await fetch(API + path, {
      ...init,
      signal: abort.signal,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null; // offline, asleep past the timeout, or blocked: all the same to the caller
  } finally {
    clearTimeout(timer);
  }
}

export function fileSpecimen(specimen: NewSpecimen): Promise<{ specimen: SharedSpecimen; editToken: string } | null> {
  return call('/api/specimens', { method: 'POST', body: JSON.stringify(specimen) });
}

export function updateSpecimen(
  id: number,
  editToken: string,
  legacy: Pick<SharedSpecimen, 'descendants' | 'influence' | 'kinInfluence'>,
): Promise<{ specimen: SharedSpecimen } | null> {
  return call(`/api/specimens/${id}`, { method: 'PUT', body: JSON.stringify({ ...legacy, editToken }) });
}

export async function fetchSpecimen(id: number): Promise<SharedSpecimen | null> {
  return (await call<{ specimen: SharedSpecimen }>(`/api/specimens/${id}`))?.specimen ?? null;
}

export async function fetchRecent(limit = 12): Promise<SharedSpecimen[] | null> {
  return (await call<{ specimens: SharedSpecimen[] }>(`/api/specimens?limit=${limit}`))?.specimens ?? null;
}

export function fetchStats(): Promise<SharedStats | null> {
  return call('/api/stats');
}
