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

// One IMAP connection is kept open between polls in a long-running worker, so checking for mail every few seconds
// costs one cheap SEARCH instead of a fresh login. Serverless runtimes close it after each poll.
let cached: ImapFlow | null = null;
const serverless = () => !!process.env.VERCEL;
async function connection(): Promise<ImapFlow> {
  if (cached && cached.usable) return cached;
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD') }, logger: false });
  client.on('error', () => { if (cached === client) cached = null; });
  client.on('close', () => { if (cached === client) cached = null; });
  await client.connect();
  cached = client;
  return client;
}
async function drop(client: ImapFlow) { if (cached === client) cached = null; try { await client.logout(); } catch { /* already closed */ } }

/**
 * Poll INBOX over IMAP for unseen mail that arrived after `since`; marks each one seen after the handler stores it.
 * Mail from our own address is skipped only if it is one of our own outgoing messages (`isOwn`), so a test creator
 * that uses the same Gmail account as the sender still has its replies read.
 */
export async function pollGmail(handle: (m: InboundMail) => Promise<void>, since: Date, isOwn: (messageId: string) => Promise<boolean> = async () => false): Promise<number> {
  const client = await connection();
  let n = 0;
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      // Older unread mail in the account is never read or marked seen.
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
        const messageId = p.messageId ?? `<imap-${uid}-${Date.now()}@gmail>`;
        if (from === env('GMAIL_USER').toLowerCase() && (await isOwn(messageId))) { await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); continue; }
        await handle({
          messageId,
          inReplyTo: p.inReplyTo ?? null,
          references: Array.isArray(p.references) ? p.references : p.references ? [p.references] : [],
          from, subject: p.subject ?? '', text: p.text ?? '', headers,
        });
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
        n++;
      }
    } finally { lock.release(); }
  } catch (e) { await drop(client); throw e; }
  if (serverless()) await drop(client);
  return n;
}
