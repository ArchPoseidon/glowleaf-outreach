import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from '../env.js';
import type { MailTransport, OutgoingMail } from './transport.js';

export const gmailTransport: MailTransport = {
  name: 'gmail',
  async send(m: OutgoingMail) {
    const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD') } });
    await t.sendMail({
      messageId: m.messageId, from: `Glowleaf Partnerships <${env('GMAIL_USER')}>`, to: m.to, subject: m.subject, text: m.body,
      inReplyTo: m.inReplyTo ?? undefined, references: m.references?.length ? m.references : undefined,
    });
  },
};

export interface InboundMail { messageId: string; inReplyTo: string | null; references: string[]; from: string; subject: string; text: string; headers: Record<string, string> }

/** Poll INBOX over IMAP for unseen mail; marks each one seen after the handler stores it. */
export async function pollGmail(handle: (m: InboundMail) => Promise<void>, since: Date): Promise<number> {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD') }, logger: false });
  let n = 0;
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    // Only mail that arrived after Gmail mode was switched on. Older unread mail in the account is never read or marked seen.
    const uids = (await client.search({ seen: false, since }, { uid: true })) || [];
    for (const uid of uids) {
      const meta = await client.fetchOne(String(uid), { internalDate: true }, { uid: true });
      if (!meta || !meta.internalDate || new Date(meta.internalDate as any).getTime() < since.getTime()) continue;
      const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      const p = await simpleParser(msg.source);
      const headers: Record<string, string> = {};
      p.headers.forEach((v, k) => { headers[k] = typeof v === 'string' ? v : String((v as any)?.text ?? ''); });
      const from = (p.from?.value?.[0]?.address ?? '').toLowerCase();
      if (from === env('GMAIL_USER').toLowerCase()) { await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); continue; }
      await handle({
        messageId: p.messageId ?? `<imap-${uid}-${Date.now()}@gmail>`,
        inReplyTo: p.inReplyTo ?? null,
        references: Array.isArray(p.references) ? p.references : p.references ? [p.references] : [],
        from, subject: p.subject ?? '', text: p.text ?? '', headers,
      });
      await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      n++;
    }
  } finally { lock.release(); await client.logout(); }
  return n;
}
