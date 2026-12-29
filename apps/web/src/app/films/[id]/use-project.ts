'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Draft, ProjectView } from '@memoryfilm/contracts';
import { canonicalJson } from '@memoryfilm/film';
import { ApiFailure, api, messageOf } from '@/lib/api';

export type SaveState = 'saved' | 'pending' | 'saving' | 'offline';
type Reply = { version: number; draft?: Draft };

/**
 * Keeps one local draft and saves it two seconds after the last change. Server actions run after
 * pending edits are saved, and only the fields an action changes are taken from its reply.
 */
export function useProject(initial: ProjectView) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState(initial.draft);
  const [save, setSave] = useState<SaveState>('saved');
  const [notice, setNotice] = useState('');
  const latest = useRef(initial.draft);
  const version = useRef(initial.version);
  const dirty = useRef(false);
  const unconfirmed = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const id = initial.id;

  const replace = (next: Draft) => {
    latest.current = next;
    setDraft(next);
  };

  const refresh = useCallback(async () => {
    const next = await api<ProjectView>(`/api/projects/${id}/status`);
    setView(next);
    if (!dirty.current && next.version > version.current) {
      version.current = next.version;
      replace(next.draft);
    }
    return next;
  }, [id]);

  const push = useCallback(async () => {
    while (dirty.current) {
      const sending = latest.current;
      dirty.current = false;
      setSave('saving');
      try {
        const reply = await api<Reply>(`/api/projects/${id}`, { method: 'PATCH', body: { version: version.current, draft: sending } });
        version.current = reply.version;
        unconfirmed.current = null;
        setSave(dirty.current ? 'pending' : 'saved');
        return;
      } catch (e) {
        dirty.current = true;
        if (!(e instanceof ApiFailure) || e.code !== 'version_conflict') {
          // The save may have landed with only the reply lost, so remember what was sent.
          unconfirmed.current = sending;
          setSave('offline');
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void enqueue(push).catch(() => undefined), 6000);
          throw e;
        }
        const server = await api<ProjectView>(`/api/projects/${id}/status`);
        const mine = unconfirmed.current !== null && canonicalJson(server.draft) === canonicalJson(unconfirmed.current);
        unconfirmed.current = null;
        version.current = server.version;
        setView(server);
        // The "other tab" was this one. Keep everything typed since and save it on top.
        if (mine) continue;
        dirty.current = false;
        replace(server.draft);
        setNotice(e.message);
        setSave('saved');
      }
    }
  }, [id]);

  /** One request at a time, in order, so versions never race inside one tab. */
  const enqueue = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = chain.current.then(work, work);
    chain.current = next.catch(() => undefined);
    return next;
  };

  const update = useCallback((change: (d: Draft) => Draft) => {
    replace(change(latest.current));
    dirty.current = true;
    setSave('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void enqueue(push).catch(() => undefined), 2000);
  }, [push]);

  const act = useCallback(<T extends Partial<Reply>>(work: (version: number) => Promise<T>, take: (keyof Draft)[] = []): Promise<T> => {
    clearTimeout(timer.current);
    return enqueue(async () => {
      await push();
      let reply: T;
      try {
        reply = await work(version.current);
      } catch (e) {
        if (e instanceof ApiFailure && e.code === 'version_conflict') {
          await refresh();
          setNotice(e.message);
        }
        throw e;
      }
      if (reply.version !== undefined) version.current = reply.version;
      if (reply.draft) replace({ ...latest.current, ...Object.fromEntries(take.map((k) => [k, reply.draft![k]])) });
      return reply;
    });
  }, [push, refresh]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    const hide = () => {
      if (document.visibilityState === 'hidden' && dirty.current) void enqueue(push).catch(() => undefined);
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [push]);

  return { id, view, draft, save, notice, setNotice, update, act, refresh, version, messageOf };
}
export type Project = ReturnType<typeof useProject>;
