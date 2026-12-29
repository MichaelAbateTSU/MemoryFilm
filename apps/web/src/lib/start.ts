export const SAVED = 'mf-new-film';
export type Start = { recipientName: string; spokenName: string; creatorName: string; pov: 'I' | 'we'; habit: string };
export const EMPTY_START: Start = { recipientName: '', spokenName: '', creatorName: '', pov: 'I', habit: '' };

export function readStart(): Start {
  try {
    return { ...EMPTY_START, ...(JSON.parse(sessionStorage.getItem(SAVED) ?? '{}') as Partial<Start>) };
  } catch {
    return EMPTY_START;
  }
}
export function writeStart(start: Start) {
  try {
    sessionStorage.setItem(SAVED, JSON.stringify(start));
  } catch { /* Private windows may refuse. The form still works. */ }
}

/** A photo picked on the home page. It stays in this tab's memory and goes nowhere until the film is started. */
let photo: File | null = null;
export const keepPhoto = (file: File | null) => { photo = file; };
export function takePhoto(): File | null {
  const file = photo;
  photo = null;
  return file;
}
