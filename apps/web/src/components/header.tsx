import Link from 'next/link';
import { currentUser } from '@/lib/server';

const link = 'inline-flex min-h-11 items-center font-bold hover:underline';

export async function Header() {
  // The header must never be the reason a page fails, for example while the database is away.
  const user = await currentUser().catch(() => null);
  return (
    <header className="bg-stage pt-[env(safe-area-inset-top)]">
      <div className="wrap flex items-center justify-between gap-4 py-2">
        <Link href="/" className="inline-flex min-h-11 items-center font-title text-[22px] font-black tracking-tight" translate="no">MemoryFilm</Link>
        <nav className="flex items-center gap-5 sm:gap-8" aria-label="Main">
          {user?.operator && <Link href="/operator" className={link}>Orders</Link>}
          {user ? (
            <>
              <Link href="/films" className={link}>My films</Link>
              <Link href="/account" className={link}>Account</Link>
            </>
          ) : (
            <Link href="/signin" className={link}>Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
