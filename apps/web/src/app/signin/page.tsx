import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Words } from '@/components/lyric';
import { Stage, Title } from '@/components/page';
import { Screen } from '@/components/screen';
import { currentUser } from '@/lib/server';
import { localPath } from '@/lib/local-path';
import { SignIn } from './sign-in';

export const metadata: Metadata = { title: 'Sign in' };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const target = localPath(next) ?? '/films';
  if (await currentUser()) redirect(target);
  return (
    <Stage aside={
      <Screen src="/art/everyone-came.webp" className="aspect-[4/3] rounded-panel" lines={
        <div aria-hidden className="lyric text-[clamp(2.2rem,4vw,3.5rem)]"><div className="is-sung"><Words text="Happy birthday," /></div><div className="text-right"><Words text="Mom." /></div></div>
      } />
    }>
      <Title lead="Use the email you started your film with. We send you a short code.">Sign in</Title>
      <div className="mt-8"><SignIn next={target} /></div>
    </Stage>
  );
}
