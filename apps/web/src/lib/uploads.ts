'use client';
import { useSyncExternalStore } from 'react';
import { api, messageOf } from './api';

export type Upload = { file: File; preview: string; progress: number; state: 'waiting' | 'sending' | 'done' | 'failed'; problem?: string };
type Ticket = { assetId: string; upload: { url: string; method: 'PUT'; headers: Record<string, string> } | null };

/** Lives outside React so uploads keep going while the customer moves between pages. */
let uploads: ReadonlyMap<string, Upload> = new Map();
const listeners = new Set<() => void>();
const queue: { projectId: string; ticket: Ticket }[] = [];
let active = 0;

function patch(id: string, change: Partial<Upload>) {
  const current = uploads.get(id);
  if (!current) return;
  uploads = new Map(uploads).set(id, { ...current, ...change });
  listeners.forEach((l) => l());
}

function put(ticket: Ticket, file: File): Promise<void> {
  const { upload } = ticket;
  // The server found the file already there.
  if (!upload) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', upload.url);
    for (const [k, v] of Object.entries(upload.headers)) xhr.setRequestHeader(k, v);
    let last = 0;
    xhr.upload.onprogress = (e) => {
      if (e.timeStamp - last < 150) return;
      last = e.timeStamp;
      patch(ticket.assetId, { progress: e.loaded / e.total });
    };
    // An earlier try got through and only the reply was lost. Supabase says so inside a 400.
    const already = () => xhr.status === 409 || (xhr.status === 400 && /"409"|Duplicate/.test(xhr.responseText));
    xhr.onload = () => (xhr.status < 300 || already() ? resolve() : reject(new Error('upload')));
    xhr.onerror = xhr.ontimeout = () => reject(new Error('upload'));
    xhr.timeout = 10 * 60_000;
    xhr.send(file);
  });
}

function pump() {
  while (active < 3 && queue.length) {
    const { projectId, ticket } = queue.shift()!;
    const item = uploads.get(ticket.assetId);
    if (!item) continue;
    active++;
    patch(ticket.assetId, { state: 'sending', progress: 0, problem: undefined });
    put(ticket, item.file)
      .then(() => api(`/api/projects/${projectId}/assets/${ticket.assetId}/complete`, { method: 'POST' }))
      .then(() => patch(ticket.assetId, { state: 'done', progress: 1 }))
      .catch((e: unknown) => patch(ticket.assetId, { state: 'failed', problem: e instanceof Error && e.message === 'upload' ? 'The upload was interrupted.' : messageOf(e) }))
      .finally(() => {
        active--;
        pump();
      });
  }
}

export function startUploads(projectId: string, files: File[], tickets: Ticket[]) {
  const next = new Map(uploads);
  tickets.forEach((t, i) => next.set(t.assetId, { file: files[i]!, preview: URL.createObjectURL(files[i]!), progress: 0, state: 'waiting' }));
  uploads = next;
  listeners.forEach((l) => l());
  queue.push(...tickets.map((ticket) => ({ projectId, ticket })));
  pump();
}

export async function retryUpload(projectId: string, assetId: string) {
  patch(assetId, { state: 'waiting', problem: undefined });
  try {
    const ticket = await api<Ticket>(`/api/projects/${projectId}/assets/${assetId}/retry`, { method: 'POST' });
    queue.push({ projectId, ticket });
    pump();
  } catch (e) {
    patch(assetId, { state: 'failed', problem: messageOf(e) });
  }
}

export function forgetUpload(assetId: string) {
  const item = uploads.get(assetId);
  if (!item) return;
  URL.revokeObjectURL(item.preview);
  const next = new Map(uploads);
  next.delete(assetId);
  uploads = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const none: ReadonlyMap<string, Upload> = new Map();
export const useUploads = () => useSyncExternalStore(subscribe, () => uploads, () => none);
