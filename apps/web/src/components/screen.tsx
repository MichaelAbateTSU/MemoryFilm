import type { ReactNode } from 'react';

/** A picture with words across the bottom. Customers' own photos are shown `whole`, so nobody loses the top of their head. */
export function Screen({ src, alt = '', position, className = '', lines, whole, children }: { src?: string; alt?: string; position?: string; whole?: boolean; className?: string; lines?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`relative overflow-hidden bg-night ${className}`}>
      {src && whole && <img src={src} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl" />}
      {src && <img src={src} alt={alt} width={1280} height={853} className={`absolute inset-0 size-full ${whole ? 'object-contain object-top' : 'object-cover'}`} style={{ objectPosition: position }} />}
      {lines && <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7">{lines}</div>}
      {children}
    </div>
  );
}
