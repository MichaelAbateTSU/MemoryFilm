import { expect, it } from 'vitest';
import { localPath } from '../../apps/web/src/lib/local-path.ts';
import { appBrowser } from '../../apps/web/src/lib/app-browser.ts';

it('keeps sign-in redirects on this site', () => {
  expect(localPath('/films/1?step=preview#x')).toBe('/films/1?step=preview#x');
  for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example/films', '/\n/evil.example', '/\t\\evil.example', 'https://evil.example', 'javascript:alert(1)', undefined, ['/a', '/b']])
    expect(localPath(bad)).toBeNull();
});

it('recognizes browsers built into social apps, and nothing else', () => {
  expect(appBrowser('Mozilla/5.0 (iPhone) AppleWebKit Mobile/15E148 Instagram 400.0.0')).toBe('Instagram');
  expect(appBrowser('Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit Chrome/140 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500]')).toBe('Facebook');
  expect(appBrowser('Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile Safari/537.36 trill_400 BytedanceWebview/d8a')).toBe('TikTok');
  expect(appBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1')).toBeNull();
});
