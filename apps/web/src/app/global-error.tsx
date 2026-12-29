'use client';
import { plain, rounded } from './fonts';
import './globals.css';

/** Shown only when the page frame itself fails. */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en" className={`${rounded.variable} ${plain.variable}`}>
      <body>
        <title>Something went wrong | MemoryFilm</title>
        <main className="flex-1 bg-stage">
          <div className="wrap py-16">
            <h1 className="title-1">Something went wrong</h1>
            <p className="mt-3 mb-7 text-lg">Your saved work is safe. If you were paying, check Account before you try again.</p>
            <button className="btn-main" onClick={reset}>Try again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
