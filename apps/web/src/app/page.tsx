import Link from 'next/link';
import { connection } from 'next/server';
import { Check } from 'lucide-react';
import { DemoFilm } from '@/components/demo-film';
import { FirstLine } from '@/components/first-line';
import { Landing } from '@/components/landing-events';
import { LastLine } from '@/components/last-line';
import { context } from '@/lib/server';

const PAIRS = [
  ['She always put an extra plate on the table in case someone came by.', 'Mom, you always put an extra plate on the table. Just in case somebody came by.'],
  ['When my car broke down after a late shift, she picked me up in pajamas. She brought a thermos of coffee.', 'You came to get me in your pajamas, with a thermos of coffee.'],
  ['I started setting an extra plate in my own home.', 'I set the table in my own place, count the people coming over, and put out one more plate.'],
] as const;

const STEPS = [
  ['Choose the photos', 'Pick 8 to 24 and put them in order. Old scans are fine.'],
  ['Write three memories', 'A little thing they always do, a day you still talk about, and what you do because of them. A sentence each is enough.'],
  ['Approve the words', 'See which memory each line came from and change anything you like. Nothing is spoken until you say so.'],
  ['Watch it all', 'The whole film is free to watch, with a small watermark. Keep it if you love it. Close the page if you don’t.'],
] as const;

const INCLUDED = [
  'One film of up to two minutes, made from 8 to 24 photos',
  'A 1080p MP4 with no watermark, for phones, computers and TVs',
  'One correction within 24 hours of delivery',
  '30 days to download it',
  'A full refund if we do not deliver it within 24 hours',
];

const leaves = (writing: boolean, voice: boolean) =>
  writing && voice ? 'The names and answers you type go to a writing service, and the words you approve go to a voice service. Your photos go to neither.'
  : writing ? 'The names and answers you type go to a writing service. Your photos do not. The voice is made on our own server.'
  : voice ? 'The words you approve go to a voice service. Your photos do not.'
  : 'Nothing goes to an outside AI service. Your words and the narration stay on our server.';

const questions = (sent: string): [string, string][] => [
  ['Who can see my photos?', 'Only you, after you sign in. There are no public pages and no share links. We do not use your photos or your film in our marketing.'],
  ['Where do my words and photos go?', sent],
  ['Is that a real person talking?', 'No. The narration is a computer voice. You can hear it say the name before you choose it, or use on-screen words with music and no voice at all.'],
  ['What if it says a name wrong?', 'Type the name the way it sounds, such as “shiv-awn” for Siobhán, and listen again. The words on screen keep the real spelling.'],
  ['What if I spot a mistake after I pay?', 'You can correct the finished film once within 24 hours, with the same photos. Your first version stays available until the new one is ready.'],
  ['When are my photos deleted?', 'A film you do not buy is deleted after 7 quiet days. A film you buy is kept for 30 days after we deliver it. You can delete either one yourself at any time.'],
];

export default async function Home() {
  await connection();
  const { drivers } = context().config;
  return (
    <>
      <Landing />
      <section className="bg-stage">
        <div className="wrap pt-1 pb-4 sm:pt-4 sm:pb-6">
          <h1 className="duet text-[min(calc((100vw_-_2.5rem)/10.6),5.4rem)]"><span>Turn family photos </span><span>into a birthday film.</span></h1>
          <p className="mt-2 text-[18px] leading-snug sm:mt-3 sm:text-[20px]">Write three memories. A voice says them over your pictures, with music and captions.</p>
        </div>
        <FirstLine />
      </section>

      <section className="on-dark bg-sung text-white" aria-labelledby="example">
        <div className="wrap py-14 lg:py-20">
          <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
            <h2 id="example" className="max-w-xl title-1">Watch a whole one. It takes a minute.</h2>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 text-[18px] sm:text-right">
              <dt>Words</dt><dd className="font-bold">Dani, who wrote them</dd>
              <dt>Voice</dt><dd className="font-bold">June, a computer voice</dd>
              <dt>Music</dt><dd className="font-bold">Kitchen Light</dd>
            </dl>
          </div>
          <div className="-mx-5 mt-8 sm:mx-0"><DemoFilm /></div>
          <p className="mt-3 text-[16px]">Dani and her mom Rosa are made up, and their pictures are drawings. Yours will use your real photos. Finished films use smaller, quieter captions than this page.</p>
        </div>
      </section>

      <section className="wrap py-16 lg:py-24" aria-labelledby="words">
        <h2 id="words" className="max-w-2xl title-1">Every line starts as something you wrote.</h2>
        <ul className="mt-10 space-y-11 lg:mt-14 lg:space-y-14">
          {PAIRS.map(([typed, said]) => (
            <li key={typed} className="grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <p className="max-w-lg text-[18px]"><span className="block text-[16px] text-soft">Dani wrote</span>{typed}</p>
              <p className="font-title text-[clamp(1.5rem,1.1rem+1.7vw,2.5rem)] leading-[1.18] font-black text-balance text-sung max-lg:pl-8 lg:pt-7 lg:text-right"><span className="block font-sans text-[16px] leading-normal font-medium text-soft">The film says</span>{said}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-tint" aria-labelledby="how">
        <div className="wrap py-16 lg:py-24">
          <h2 id="how" className="title-1">What you do</h2>
          <ol className="mt-8 overflow-hidden rounded-panel bg-white">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="grid items-baseline gap-x-8 gap-y-1 px-5 py-6 even:bg-white odd:bg-stage/70 sm:px-8 md:grid-cols-[2.5rem_19rem_minmax(0,1fr)]">
                <span aria-hidden className="font-title text-[26px] leading-none font-black text-sung">{i + 1}</span>
                <h3 className="text-[22px] font-black">{title}</h3>
                <p className="max-w-[60ch] text-[18px]">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-stage" aria-labelledby="price">
        <div className="wrap py-16 lg:py-24">
          <h2 id="price" className="duet text-[clamp(4rem,19vw,15rem)] leading-[0.95] text-sung"><span><span className="sr-only">The price is </span>$10,</span><span>once.</span></h2>
          <div className="mt-8 grid items-end gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_auto]">
            <ul className="grid gap-x-12 gap-y-3 text-[18px] md:grid-cols-2">
              {INCLUDED.map((x) => <li key={x} className="flex gap-3"><Check aria-hidden size={24} strokeWidth={3.5} className="mt-0.5 shrink-0 text-sung" />{x}</li>)}
            </ul>
            <Link href="/create" className="btn-main px-7 text-[18px]">Start with my photos</Link>
          </div>
        </div>
      </section>

      <section className="wrap py-16 lg:py-24" aria-labelledby="questions">
        <h2 id="questions" className="max-w-2xl title-1">Before you hand over your photos</h2>
        <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
          {questions(leaves(drivers.story === 'openai', drivers.speech === 'google')).map(([q, a]) => (
            <div key={q}><dt className="font-title text-[22px] leading-snug font-extrabold">{q}</dt><dd className="mt-2 max-w-[60ch] text-[18px]">{a}</dd></div>
          ))}
        </dl>
        <p className="mt-9"><Link href="/privacy" className="btn-quiet">Read the whole privacy page</Link></p>
      </section>
      <LastLine />
    </>
  );
}
