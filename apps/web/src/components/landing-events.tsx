'use client';
import { useEffect } from 'react';
import { report } from '@/lib/api';

/** Counts the visit and remembers a referral code for this tab. Nothing about the visitor is kept. */
export function Landing() {
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref && /^[\w-]{1,32}$/.test(ref)) sessionStorage.setItem('mf-ref', ref);
    report('landing_view');
  }, []);
  return null;
}
