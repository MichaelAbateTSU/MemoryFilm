'use client';
import { Stage, Title } from '@/components/page';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Stage>
      <Title lead="Your saved work is safe. If you were paying, check Account before you try again.">Something went wrong</Title>
      <button className="btn-main mt-8" onClick={reset}>Try again</button>
    </Stage>
  );
}
