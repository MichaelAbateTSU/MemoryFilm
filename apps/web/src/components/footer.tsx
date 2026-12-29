import Link from 'next/link';

const LINKS = [['/create', 'Make a film'], ['/help', 'Help'], ['/privacy', 'Privacy'], ['/terms', 'Terms and refunds']] as const;

export function Footer() {
  return (
    <footer className="on-dark bg-ink pb-[env(safe-area-inset-bottom)] text-white">
      <div className="wrap flex flex-wrap items-center gap-x-10 gap-y-1 py-6">
        <span className="mr-auto font-title text-lg font-black" translate="no">MemoryFilm</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-7">
          {LINKS.map(([href, label]) => <Link key={href} href={href} className="inline-flex min-h-11 items-center hover:underline">{label}</Link>)}
        </nav>
      </div>
    </footer>
  );
}
