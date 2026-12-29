import { useSyncExternalStore } from 'react';

let name = '';
const listeners = new Set<() => void>();

/** What the visitor calls the person, shared between the top and the bottom of the home page. */
export const setTypedName = (next: string) => {
  name = next;
  listeners.forEach((l) => l());
};
export const useTypedName = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => name, () => '');
