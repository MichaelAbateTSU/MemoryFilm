import type { Offer } from '@memoryfilm/contracts';
import { finish } from '@memoryfilm/db';
import type { Job } from '@memoryfilm/db';
import type { Ctx } from '@memoryfilm/services';

type Row = {
  id: string; kind: string; state: string; edition: number; order_id: string; reference: string; email: string;
  correction_deadline: Date | null; expires_at: Date; deleted_at: Date | null; bytes: number | null;
  offer: Offer; amount_cents: number; refunded_cents: number; currency: string; paid_at: Date | null; due_at: Date | null; refund_reason: string | null; reply: string | null;
};
const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
const moment = (d: Date) => d.toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' });

const money = (cents: number, currency: string) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency });
const WHY: Record<string, string> = {
  auto_late: 'We could not finish your film within 24 hours, so we refunded it, as our terms promise.',
  auto_duplicate: 'You paid twice for the same film, so we refunded the second payment. Your film is not affected.',
  auto_deleted: 'Your payment arrived after the film was deleted, so we refunded it.',
};

/** Subjects never include anyone's name, because they show on lock screens. */
function compose(n: Row, url: string, support: string): { subject: string; text: string } | null {
  const page = `${url}/orders/${n.order_id}`;
  const foot = `\n\nOrder ${n.reference}. Questions? Write to ${support}.`;
  const size = n.bytes ? ` (${Math.max(1, Math.round(n.bytes / 1e6))} MB)` : '';
  const keep = `We delete your photos and film on ${day(n.expires_at)}, so save a copy before then.`;
  switch (n.kind) {
    case 'receipt':
      return {
        subject: `Order ${n.reference} confirmed`,
        text: `Thank you. We received your payment and your film is in line to be made.\n\n${n.offer.name}: ${money(n.amount_cents, n.currency)}\nPaid ${moment(n.paid_at!)}\nOne payment. It does not renew.\n\nYou get a ${n.offer.width} × ${n.offer.height} MP4 and ${n.offer.corrections} correction within ${n.offer.correctionHours} hours of delivery. We keep the film for ${n.offer.keepDays} days.\n\nYour order page shows how long it should take. We will email you again when it is done. If it is not delivered by ${moment(n.due_at!)}, we refund you in full.\n\nFollow it here:\n${page}${foot}`,
      };
    case 'delivered':
      return {
        subject: 'Your film is ready',
        text: `Your film is finished.\n\nSign in to download it${size}:\n${page}\n\nIt is a standard MP4. It plays on phones, computers and TVs.\n\n${
          n.correction_deadline ? `Spotted a mistake? One correction is included until ${moment(n.correction_deadline)}.\n\n` : ''}${keep}${foot}`,
      };
    case 'corrected':
      return { subject: 'Your corrected film is ready', text: `Your corrected film is finished.\n\nSign in to download it${size}:\n${page}\n\n${keep}${foot}` };
    case 'failed':
      return {
        subject: 'Your film is delayed',
        text: `Your payment went through, but we hit a problem while making the film. You do not need to pay again.\n\nA person has been told. If it is not finished by ${n.due_at ? moment(n.due_at) : 'tomorrow'}, we refund you in full.\n\n${page}${foot}`,
      };
    case 'correction_failed':
      return {
        subject: 'Your correction is delayed',
        text: `We hit a problem while making your correction. It has not been used up, and your first film is still there to download.\n\n${page}${foot}`,
      };
    case 'expiring':
      return { subject: 'Save your film before we delete it', text: `${keep}\n\nDownload it here:\n${page}${foot}` };
    case 'refunded':
      return { subject: 'Your refund is on its way', text: `${WHY[n.refund_reason ?? ''] ?? 'We refunded your order.'}\n\nRefunded: ${money(n.refunded_cents, n.currency)}. Banks usually show it within 5 to 10 days.\n\n${page}${foot}` };
    case 'partly_refunded':
      return { subject: 'Part of your payment is on its way back', text: `We refunded ${money(n.refunded_cents, n.currency)} of the ${money(n.amount_cents, n.currency)} you paid. Banks usually show it within 5 to 10 days. Your film is not affected.\n\n${page}${foot}` };
    case 'answered':
      return n.reply ? { subject: 'An answer about your order', text: `You wrote to us about order ${n.reference}. Here is our answer.\n\n${n.reply}\n\n${page}${foot}` } : null;
    default:
      return null;
  }
}

export async function sendNotice(ctx: Ctx, job: Extract<Job, { type: 'send_email' }>) {
  const [n] = await ctx.sql<Row[]>`
    select n.*, o.reference, o.correction_deadline, o.offer, o.amount_cents, o.refunded_cents, o.currency, o.paid_at, o.due_at, o.refund_reason, u.email,
      (select c.reply from support_cases c where n.kind = 'answered' and c.order_id = o.id and c.number = n.edition) as reply, p.expires_at, p.deleted_at,
      (select a.bytes from exports e join assets a on a.id = e.asset_id where e.order_id = o.id and e.edition = n.edition) as bytes
    from notifications n join orders o on o.id = n.order_id join users u on u.id = o.owner_id join projects p on p.id = o.project_id
    where n.id = ${job.payload.notificationId}`;
  const mail = n && n.state === 'queued' && (['refunded', 'partly_refunded', 'answered'].includes(n.kind) || !n.deleted_at) ? compose(n, ctx.config.APP_URL, ctx.config.SUPPORT_EMAIL) : null;
  if (!n || !mail) return finish(ctx.sql, job);
  const { id } = await ctx.mailer.send({ to: n.email, key: `notice:${n.id}`, ...mail });
  await finish(ctx.sql, job, async (tx) => {
    await tx`update notifications set state = 'sent', provider_id = ${id} where id = ${n.id}`;
  });
}
