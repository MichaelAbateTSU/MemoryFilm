import { Children, cloneElement, isValidElement } from 'react';
import type { ReactElement, ReactNode, RefObject } from 'react';

/** The title of a working page. It takes focus when a step changes, so screen readers hear it. */
export function Title({ children, lead, focus, live }: { children: ReactNode; lead?: ReactNode; focus?: RefObject<HTMLHeadingElement | null>; live?: Record<string, string> }) {
  return (
    <div className="max-w-3xl">
      <h1 className="title-1" ref={focus} tabIndex={focus ? -1 : undefined} {...live}>{children}</h1>
      {lead && <p className="mt-3 text-[18px]">{lead}</p>}
    </div>
  );
}

/** A page that is all one color, for the moments with a single thing to do. */
export function Stage({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="h-full min-h-[calc(100dvh-9rem)] bg-stage">
      <div className="wrap grid gap-x-16 gap-y-10 pt-6 pb-14 sm:pt-12 lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
        <div className="min-w-0">{children}</div>
        {aside && <div className="min-w-0 max-lg:hidden">{aside}</div>}
      </div>
    </div>
  );
}

/** A white page for looking things up or getting work done. */
export const Sheet = ({ children }: { children: ReactNode }) => <div className="wrap pt-8 pb-16 sm:pt-12">{children}</div>;

const idOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Long text with its headings listed beside it, like the index of a songbook. */
export function Songbook({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const index: [string, string][] = [];
  const body = Children.map(children, (c) => {
    if (!isValidElement(c) || c.type !== 'h2') return c;
    const text = String((c.props as { children: ReactNode }).children);
    const id = idOf(text);
    index.push([id, text]);
    return cloneElement(c as ReactElement<{ id?: string }>, { id });
  });
  return (
    <Sheet>
      <Title lead={lead}>{title}</Title>
      <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start">
          <ul className="overflow-hidden rounded-panel [&>li:nth-child(odd)]:bg-tint">
            {index.map(([id, text]) => <li key={id}><a href={`#${id}`} className="flex min-h-11 items-center px-4 py-2 leading-snug hover:bg-sung hover:text-white">{text}</a></li>)}
          </ul>
        </nav>
        <article className="max-w-[66ch] text-[18px] leading-relaxed [&_a]:font-bold [&_a]:underline [&_h2]:mt-11 [&_h2]:mb-3 [&_h2]:text-[26px] [&_h2:first-child]:mt-0 [&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">{body}</article>
      </div>
    </Sheet>
  );
}

/** The next step, always within reach of a thumb. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 mt-10 border-t-3 border-ink bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 py-3">{children}</div>
    </div>
  );
}
