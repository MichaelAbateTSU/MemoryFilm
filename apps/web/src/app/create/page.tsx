import type { Metadata } from 'next';
import { currentUser } from '@/lib/server';
import { Create } from './create';

export const metadata: Metadata = { title: 'Make a birthday film' };

export default async function Page() {
  return <Create signedIn={Boolean(await currentUser())} />;
}
