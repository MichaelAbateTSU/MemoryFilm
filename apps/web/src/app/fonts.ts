import localFont from 'next/font/local';

/** Titles, buttons and lyrics. The rounded gothic of karaoke screens. SIL Open Font License. */
export const rounded = localFont({
  src: [
    { path: '../../node_modules/@fontsource/m-plus-rounded-1c/files/m-plus-rounded-1c-latin-900-normal.woff2', weight: '900' },
    { path: '../../node_modules/@fontsource/m-plus-rounded-1c/files/m-plus-rounded-1c-latin-800-normal.woff2', weight: '800' },
  ],
  variable: '--font-rounded',
  // Its ellipsis sits in the middle of the line, as Japanese is set. Take that one from the next font.
  declarations: [{ prop: 'unicode-range', value: 'U+0000-2025, U+2027-FFFF' }],
});
/** Everything else. The same family without the round ends. SIL Open Font License. */
export const plain = localFont({
  src: [
    { path: '../../node_modules/@fontsource/m-plus-2/files/m-plus-2-latin-500-normal.woff2', weight: '500' },
    { path: '../../node_modules/@fontsource/m-plus-2/files/m-plus-2-latin-700-normal.woff2', weight: '700' },
  ],
  variable: '--font-plain',
});
