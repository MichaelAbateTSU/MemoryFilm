import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Songbook } from '@/components/page';
import { context } from '@/lib/server';

export const metadata: Metadata = { title: 'Terms' };

export default async function Page() {
  await connection();
  const support = context().config.SUPPORT_EMAIL;
  return (
    <Songbook title="Terms and refunds" lead="For our pilot in the United States. Draft of December 23, 2026, not yet reviewed by a lawyer.">
      <h2>Who can use it</h2>
      <p>You must be 18 or older. You must have permission to use the photos and stories you add. Do not upload anything unlawful, sexual pictures of anyone under 18, or anything meant to hurt or mislead someone. We may remove a film and close an account that breaks these rules.</p>
      <h2>What you pay for</h2>
      <p>$10 buys one 1080p film of up to two minutes, and one correction. You can send the correction within 24 hours of delivery, using the same photos. You can watch the full film with a watermark before you pay. It is one payment. Nothing renews.</p>
      <h2>Refunds</h2>
      <p>If we do not deliver your film within 24 hours of payment, we refund you in full without you asking. If you pay twice for the same film, we refund the second payment. If something else is wrong, tell us from your order page or at <a href={`mailto:${support}`}>{support}</a>. We will try to put it right. These promises do not replace any rights the law gives you.</p>
      <h2>What is yours</h2>
      <p>Your photos and stories stay yours. You may play and share your finished film privately, including the music in it. The music may not be taken out and used on its own. We do not use your film in our marketing.</p>
      <h2>Computer-made parts</h2>
      <p>The narration is a computer voice. A computer may help write the script. You check and approve every word before it is spoken.</p>
      <h2>Keep a copy</h2>
      <p>We keep a finished film for 30 days after delivery, and delete it on the date shown on your order. Please download yours before then.</p>
    </Songbook>
  );
}
