export const STEPS = [
  { id: 'photos', label: 'Photos' },
  { id: 'memories', label: 'Memories' },
  { id: 'words', label: 'Words' },
  { id: 'preview', label: 'Film' },
] as const;
export type Step = (typeof STEPS)[number]['id'];
