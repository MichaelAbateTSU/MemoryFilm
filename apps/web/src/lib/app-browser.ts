const APPS: [RegExp, string][] = [[/Instagram/i, 'Instagram'], [/FBAN|FBAV|FB_IAB/, 'Facebook'], [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'], [/Pinterest/i, 'Pinterest'], [/Snapchat/i, 'Snapchat']];
/** Names the app whose built-in browser this is, or null for a real browser. */
export const appBrowser = (userAgent: string) => APPS.find(([mark]) => mark.test(userAgent))?.[1] ?? null;
