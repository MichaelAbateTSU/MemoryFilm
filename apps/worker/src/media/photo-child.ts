/** Decodes one untrusted image in its own process, so a hostile file can only take down this child. */
import { PhotoRejected, normalizePhoto } from './photo.ts';

const [file, outDir] = process.argv.slice(2);
try {
  process.stdout.write(JSON.stringify({ ok: await normalizePhoto(file!, outDir!) }));
} catch (e) {
  if (!(e instanceof PhotoRejected)) throw e;
  process.stdout.write(JSON.stringify({ rejected: e.code }));
}
