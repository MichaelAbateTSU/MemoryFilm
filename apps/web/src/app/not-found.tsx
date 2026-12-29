import type { Metadata } from 'next';
import Link from 'next/link';
import { Stage, Title } from '@/components/page';
import { Screen } from '@/components/screen';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <Stage aside={<Screen src="/art/the-driveway.webp" className="aspect-[4/3] rounded-panel" />}>
      <Title lead="The film may have been deleted, or you may be signed in with a different email.">We could not find that page</Title>
      <div className="mt-8 flex flex-wrap items-center gap-6"><Link className="btn-main" href="/films">Go to my films</Link><Link className="btn-quiet" href="/help">Get help</Link></div>
    </Stage>
  );
}
