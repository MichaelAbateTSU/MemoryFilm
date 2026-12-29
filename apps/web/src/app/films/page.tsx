import type { Metadata } from 'next';
import Link from 'next/link';
import { listProjects } from '@memoryfilm/services';
import { Words } from '@/components/lyric';
import { Sheet, Stage, Title } from '@/components/page';
import { Screen } from '@/components/screen';
import { context, requirePageUser } from '@/lib/server';
import { formatDay } from '@/lib/api';

export const metadata: Metadata = { title: 'My films' };

export default async function Page() {
  const user = await requirePageUser('/films');
  const films = await listProjects(context(), user);
  if (films.length === 0)
    return (
      <Stage>
        <Title lead="Nothing here yet. Your photos can change that.">My films</Title>
        <Link href="/create" className="btn-main mt-8 max-sm:w-full">Make a birthday film</Link>
        <p className="mt-8">Looking for a film you made before? It may have reached its deletion date. Your past orders are in <Link href="/account" className="link">your account</Link>.</p>
      </Stage>
    );
  return (
    <Sheet>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <Title>My films</Title>
        <Link href="/create" className="btn-plain max-sm:hidden">Make a birthday film</Link>
      </div>
      <ul className="mt-9 grid gap-x-8 gap-y-12 lg:grid-cols-2">
        {films.map((f) => {
          const order = f.orderId && `/orders/${f.orderId}`;
          return (
            <li key={f.id}>
              <Link href={f.delivered && order ? order : `/films/${f.id}`} className="group block rounded-panel">
                <h2 className="sr-only">For {f.name || 'someone'}</h2>
                <Screen src={f.coverUrl ?? undefined} whole className="aspect-video rounded-panel" lines={
                  <div aria-hidden className={`lyric line-clamp-2 overflow-visible text-[clamp(1.9rem,1.4rem+1.6vw,2.8rem)] ${f.delivered ? 'is-sung' : ''}`}><Words text={`For ${f.name || 'someone'}`} /></div>
                } />
              </Link>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6">
                <p><strong>{f.delivered ? 'Finished.' : f.orderId ? 'Paid. Being made.' : 'Not finished.'}</strong> {(!f.orderId || f.delivered) && <>{f.delivered ? 'Download it before' : 'Deleted if you leave it until'} {formatDay(f.expiresAt)}.</>}</p>
                {f.delivered ? <Link href={`/films/${f.id}`} className="btn-quiet">Open the editor</Link> : order ? <Link href={order} className="btn-quiet">See the order</Link> : <Link href={`/films/${f.id}`} className="btn-quiet">Keep going</Link>}
              </div>
            </li>
          );
        })}
      </ul>
      <Link href="/create" className="btn-plain mt-12 w-full sm:hidden">Make a birthday film</Link>
    </Sheet>
  );
}
