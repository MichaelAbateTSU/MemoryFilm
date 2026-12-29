'use client';
import Link from 'next/link';
import { useTypedName } from '@/lib/typed-name';
import { Words } from './lyric';

/** The end of the page says happy birthday to whoever was named at the top of it. */
export function LastLine() {
  const name = useTypedName().trim() || 'Mom';
  return (
    <section className="relative flex min-h-[clamp(26rem,80svh,46rem)] items-end overflow-hidden bg-night" aria-label="Start your film">
      <img src="/art/birthday.webp" alt="" loading="lazy" width={1280} height={853} className="absolute inset-0 size-full object-cover object-[50%_18%]" />
      <div className="on-dark wrap relative pb-8">
        <p className="sr-only">Happy birthday, {name}.</p>
        <div aria-hidden className="lyric is-sung text-[clamp(2.1rem,1rem+6vw,6rem)]">
          <div><Words text="Happy birthday," /></div>
          <div className="text-right break-words"><Words text={`${name}.`} /></div>
        </div>
        <Link href="/create" className="btn-main mt-5 px-7 text-[18px] max-sm:w-full">Make their film</Link>
      </div>
    </section>
  );
}
