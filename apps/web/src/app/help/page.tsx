import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Songbook } from '@/components/page';
import { context } from '@/lib/server';

export const metadata: Metadata = { title: 'Help' };

export default async function Page() {
  await connection();
  const support = context().config.SUPPORT_EMAIL;
  return (
    <Songbook title="Help" lead="Short answers first. A person if you need one.">
      <h2>How do I play the film?</h2>
      <p>It is a standard MP4. It opens on any recent phone, computer or TV.</p>
      <ul>
        <li>On an iPhone, open the download in Files, tap Share, then Save Video.</li>
        <li>On a TV, use AirPlay, Chromecast or a USB stick.</li>
        <li>In a group chat, attach it like any other video. Some apps shrink it. Send the file itself if you want full quality.</li>
      </ul>
      <h2>The voice says a name wrong</h2>
      <p>Under Words, spell the name the way it sounds. For example, type “shiv-awn” for Siobhán. The captions keep the real spelling. Press “Hear” to check it. If it still sounds wrong, choose “No voice” and the words will appear on screen with the music.</p>
      <h2>I found a mistake after paying</h2>
      <p>One correction is included for 24 hours after we deliver the film. Open your order and choose “Correct my film.” Your first film stays available until the new one is ready.</p>
      <h2>A photo will not upload</h2>
      <p>We accept JPEG, PNG, WebP and HEIC files up to 20 MB and 50 megapixels each. If one fails, the others are safe. Press “Try again” on that photo, or remove it and choose another.</p>
      <h2>I paid, but the film has not arrived</h2>
      <p>Open <Link href="/account">your account</Link> and choose the order. It shows where your film is in line and how long it should take. If it is not delivered within 24 hours of payment, we refund you in full. You never need to pay twice.</p>
      <h2>I closed the page, changed phones or lost the email</h2>
      <p><Link href="/signin">Sign in</Link> with the same email address on any device. Unfinished films are under My films, and every order is under Account.</p>
      <h2>I came from Instagram, Facebook or TikTok and something does not work</h2>
      <p>Those apps open links in their own small browser, which can block photos and downloads. Open the menu in the corner, choose “Open in browser”, and sign in there.</p>
      <h2>I want a refund</h2>
      <p>Open the order under <Link href="/account">Account</Link> and choose “I want a refund”. Nothing renews, so there is nothing to cancel.</p>
      <h2>Talk to a person</h2>
      <p>Use the form on your order, or write to <a href={`mailto:${support}`}>{support}</a>. Include your order number, which starts with MF.</p>
      <h2>Report a photo or film</h2>
      <p>If someone used your picture or work without permission, write to <a href={`mailto:${support}?subject=Report`}>{support}</a>. Films are private, so tell us what you saw and where.</p>
    </Songbook>
  );
}
