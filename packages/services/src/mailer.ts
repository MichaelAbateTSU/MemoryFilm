import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { Config } from './config.ts';
import { ProviderError } from './errors.ts';
import { sha256 } from './tokens.ts';

export type Mail = { to: string; subject: string; text: string; /** Repeated sends of the same key share a message id. */ key: string };
export type Mailer = { send(mail: Mail): Promise<{ id: string }> };

export const mailHtml = (text: string) => html(text);
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function html(text: string) {
  const body = escape(text)
    .split('\n\n')
    .map((p) => `<p style="margin:0 0 18px">${p.replace(/(https?:\/\/\S+)/g, '<a href="$1" style="color:#1f38d8;font-weight:700">$1</a>').replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><body style="margin:0;background:#fff"><div style="background:#ffaecb;color:#1a1033;font:900 21px/1 'Arial Rounded MT Bold','Hiragino Maru Gothic ProN',Verdana,sans-serif;padding:20px 24px">MemoryFilm</div><div style="font:17px/1.55 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#1a1033;max-width:560px;padding:26px 24px;overflow-wrap:anywhere">${body}</div></body></html>`;
}

export function createMailer(config: Config): Mailer {
  if (config.drivers.email === 'outbox') {
    const dir = path.join(config.dataDir, 'outbox');
    return {
      async send(mail) {
        const id = `outbox-${sha256(mail.key).slice(0, 24)}`;
        await mkdir(dir, { recursive: true });
        await writeFile(path.join(dir, `${id}.json`), JSON.stringify({ ...mail, sentAt: new Date().toISOString() }, null, 2));
        return { id };
      },
    };
  }
  const transport = nodemailer.createTransport({ url: config.SMTP_URL!, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }, { from: config.EMAIL_FROM });
  const domain = new URL(config.APP_URL).hostname;
  return {
    async send(mail) {
      const messageId = `<${sha256(mail.key).slice(0, 32)}@${domain}>`;
      try {
        await transport.sendMail({ to: mail.to, subject: mail.subject, text: mail.text, html: html(mail.text), messageId, replyTo: config.SUPPORT_EMAIL });
        return { id: messageId };
      } catch (e) {
        const code = (e as { responseCode?: number }).responseCode ?? 0;
        throw new ProviderError(`email_${code || 'unreachable'}`, code < 500);
      }
    },
  };
}
