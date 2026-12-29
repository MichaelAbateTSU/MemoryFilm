import { existsSync } from 'node:fs';

/** An installed Chrome saves Remotion a download. Without one, it fetches its own on the first render. */
export function chromeForRendering(): string | undefined {
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
}
