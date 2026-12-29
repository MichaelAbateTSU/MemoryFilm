import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Songbook } from '@/components/page';
import { context } from '@/lib/server';

export const metadata: Metadata = { title: 'Privacy' };

export default async function Page() {
  await connection();
  const { config } = context();
  const { drivers } = config;
  return (
    <Songbook title="Privacy" lead="What this service does with your photos and words, in plain language. Draft of December 23, 2026, not yet reviewed by a lawyer.">
      <h2>What we collect</h2>
      <ul>
        <li>Your email address, to sign you in and tell you when a film is ready.</li>
        <li>The photos, names and memories you add to a film.</li>
        <li>Order records, such as the amount and date. We never see your card number.</li>
        <li>Messages you send us about an order.</li>
        <li>The date you agreed to the terms and confirmed you may use the photos.</li>
      </ul>
      <h2>Who else handles it</h2>
      <ul>
        <li><strong>Writing.</strong> {drivers.story === 'openai' ? 'The names and answers you type are sent to OpenAI to draft the script. We ask OpenAI not to store them as application data. It may keep abuse-monitoring logs for up to 30 days. Your photos, email and file names are never sent.' : 'No outside writing service is used. Your answers stay on our server.'}</li>
        <li><strong>Voice.</strong> {drivers.speech === 'google' ? 'The words you approve are sent to Google Cloud Text-to-Speech to be read aloud.' : 'Narration is made on our own server. Your words are not sent to a voice company.'}</li>
        <li><strong>Storage and sign-in.</strong> {drivers.storage === 'supabase' ? 'Photos and films are kept in a private Supabase storage bucket.' : 'Photos and films are kept on our own server.'}{drivers.auth === 'supabase' && ' Supabase also sends and checks your sign-in code.'}</li>
        <li><strong>Payment.</strong> {drivers.payments === 'stripe' ? 'Stripe takes your payment and sends the receipt. It receives your email and order number, and nothing about your film.' : 'This site is in demo mode and takes no payments.'}</li>
        <li><strong>Email.</strong> Our messages never include names from your film. We only write about your films and orders.</li>
      </ul>
      <h2>How long we keep it</h2>
      <ul>
        <li>If no photo finishes uploading, we delete the film after 24 hours.</li>
        <li>A film you do not buy is deleted after 7 days without changes, and always within 30 days.</li>
        <li>A film you buy is kept for 30 days after delivery. We email you before it goes.</li>
        <li>Order records are kept for as long as accounting and dispute rules require. They contain nothing from your film.</li>
        <li>Messages about an order are erased 180 days after we answer them.</li>
        <li>An account with no films is closed a year after you last signed in.</li>
      </ul>
      <h2>Your choices</h2>
      <p>Under <Link href="/account">Account</Link> you can download your data, sign out everywhere, or close your account. Closing it deletes your films, photos and messages and removes your email address from our records. You can change names and words in a film at any time. To correct your email address, write to us.</p>
      <h2>Children in photos</h2>
      <p>Only adults can use this service. Family photos often include children. Add them only if you are allowed to. We do not use face recognition, and we never identify the people in your photos.</p>
      <h2>Deleting a film</h2>
      <p>“Delete this film” ends access at once and removes the photos, words, recordings and finished film from our storage, usually within minutes. A second check runs a few hours later. A download link that was already open can work for up to one hour if the file has not been removed yet. Database backups made by our host may hold deleted text until they are replaced. If we ever restore one, films you deleted are deleted again.</p>
      <h2>Location and hidden photo data</h2>
      <p>Phones can store where a photo was taken inside the file. The copies we use for previews and films have that removed. We read the date it was taken so you can sort your photos. The untouched original is kept privately until the film is deleted.</p>
      <h2>Measuring the site</h2>
      <p>We count steps such as “preview ready” and “paid.” These counts never include names, answers, photos or your email. We use one cookie, which keeps you signed in. We use no advertising trackers, do not sell or share your data, and never use your film in our marketing.</p>
      <h2>Questions</h2>
      <p>Write to <a href={`mailto:${config.SUPPORT_EMAIL}`}>{config.SUPPORT_EMAIL}</a>.</p>
    </Songbook>
  );
}
