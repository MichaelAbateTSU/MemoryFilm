/**
 * Returns the value only if a browser would stay on this site. It is parsed rather than matched,
 * because browsers drop tabs and newlines and treat backslashes as slashes.
 */
export function localPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  const base = 'https://local.invalid';
  try {
    const url = new URL(value, base);
    const path = url.pathname + url.search + url.hash;
    return url.origin === base && !path.startsWith('//') ? path : null;
  } catch {
    return null;
  }
}
