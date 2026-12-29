import type { ApiError } from '@memoryfilm/contracts';

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly requestId?: string) {
    super(message);
  }
}

export async function api<T = { ok: true }>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiFailure(0, 'offline', 'We could not reach MemoryFilm. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!res.ok || !data) throw new ApiFailure(res.status, data?.error?.code ?? 'internal', data?.error?.message ?? 'Something went wrong. Please try again.', data?.error?.requestId);
  return data;
}

export const messageOf = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
export const report = (name: 'landing_view' | 'demo_played' | 'preview_75', projectId?: string) =>
  void api('/api/events', { body: { name, projectId } }).catch(() => undefined);

export const formatDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
export const formatMoment = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
export const formatMoney = (cents: number, currency = 'usd') => (cents / 100).toLocaleString('en-US', { style: 'currency', currency });
