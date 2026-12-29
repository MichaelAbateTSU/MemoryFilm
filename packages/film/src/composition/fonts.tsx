import { useEffect, useState } from 'react';
import { cancelRender, continueRender, delayRender } from 'remotion';

const loaded = new Map<string, Promise<void>>();

function load(base: string): Promise<void> {
  const existing = loaded.get(base);
  if (existing) return existing;
  const promise = Promise.all(
    [['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122'],
     ['latin-ext', 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF'],
     ['vietnamese', 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB']].map(
      async ([subset, unicodeRange]) => {
        const face = new FontFace('Newsreader Film', `url(${base}/fonts/newsreader-${subset}.woff2) format("woff2")`, { weight: '200 800', unicodeRange });
        document.fonts.add(face);
        await face.load();
      },
    ),
  ).then(() => undefined);
  loaded.set(base, promise);
  return promise;
}

/** Holds rendering until the bundled font is ready, so exports never fall back to a system font. */
export function FilmFonts({ base }: { base: string }) {
  const [handle] = useState(() => delayRender('Loading film fonts'));
  useEffect(() => {
    load(base).then(() => continueRender(handle), cancelRender);
  }, [base, handle]);
  return null;
}
