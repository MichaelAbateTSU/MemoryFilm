'use client';
import { useEffect, useState } from 'react';
import { appBrowser } from '@/lib/app-browser';
import { Notice } from './notice';

/** Browsers inside social apps often block photo pickers and downloads, and forget sign-ins. */
export function InAppHint({ why }: { why: string }) {
  const [app, setApp] = useState<string | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  useEffect(() => setApp(appBrowser(navigator.userAgent)), []);
  if (!app) return null;
  const copy = () => navigator.clipboard.writeText(window.location.href).then(() => setCopied('yes'), () => setCopied('failed'));
  return (
    <Notice>
      <strong>You are inside {app}.</strong> {why} Open the menu in the corner and choose “Open in browser”, or{' '}
      <button className="link" onClick={() => void copy()}>copy the link</button> and paste it into Safari or Chrome.
      <span aria-live="polite">{copied === 'yes' ? ' Copied.' : copied === 'failed' ? ` This is the link: ${window.location.href}` : ''}</span>
    </Notice>
  );
}
