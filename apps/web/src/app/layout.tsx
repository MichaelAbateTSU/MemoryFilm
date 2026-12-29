import type { Metadata, Viewport } from 'next';
import { plain, rounded } from './fonts';
import './globals.css';
import { Header } from '@/components/header';
import { Footer } from '@/components/footer';

const title = 'MemoryFilm: turn family photos into a birthday film';
const description = 'Pick your photos and write three memories. A voice says them over your pictures. Watch the finished film free, then pay $10 if you want to keep it. No subscription.';
export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || 'http://localhost:3000'),
  title: { default: title, template: '%s | MemoryFilm' },
  description,
  openGraph: { type: 'website', siteName: 'MemoryFilm', title, description, images: [{ url: '/demo/share.jpg', width: 1200, height: 630, alt: 'A table set for three with one extra plate, and the words: Turn family photos into a birthday film.' }] },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { themeColor: '#ffaecb', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${rounded.variable} ${plain.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3 focus:font-bold">Skip to content</a>
        <Header />
        <main id="main" className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
