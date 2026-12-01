import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from '../env.js';
import type { MailTransport, OutgoingMail } from './transport.js';

// One pooled SMTP connection set, reused across sends: a warm send takes ~1s instead of ~2s for a fresh TLS login each time.
let smtp: ReturnType<typeof nodemailer.createTransport> | null = null;
function smtpTransport() {
  return (smtp ??= nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 3, maxMessages: 200, auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD') } }));
}
export const gmailTransport: MailTransport = {
  name: 'gmail',
  async send(m: OutgoingMail) {
    const t = smtpTransport();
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
  let handled = 0;
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      // Older unread mail in the account is never read or marked seen.
      const uids = (await client.search({ seen: false, since }, { uid: true })) || [];
      if (uids.length) {
        // One IMAP command fetches every new message (many small round trips to Gmail cost ~1s each, which used to add up to a minute).
        // Two light commands: dates first (tiny), then full messages only for mail that arrived after the cut-off.
        // (IMAP's SINCE is day-granular, so a busy day's older unread mail, such as bounce notices, must not be downloaded every poll.)
        const fresh: number[] = [];
        for await (const m of client.fetch(uids, { uid: true, internalDate: true }, { uid: true })) {
          if (m.internalDate && new Date(m.internalDate as any).getTime() >= since.getTime()) fresh.push(m.uid);
        }
        const raw: { uid: number; source: Buffer; at: number }[] = [];
        if (fresh.length) for await (const m of client.fetch(fresh, { uid: true, internalDate: true, source: true }, { uid: true })) {
          if (m.source) raw.push({ uid: m.uid, source: m.source, at: new Date(m.internalDate as any).getTime() });
        }
        const batch: { uid: number; mail: InboundMail }[] = [];
        const ownUids: number[] = [];
        for (const r of raw.sort((x, y) => x.uid - y.uid)) {
          const p = await simpleParser(r.source);
          const headers: Record<string, string> = {};
          p.headers.forEach((v, k) => { headers[k] = typeof v === 'string' ? v : String((v as any)?.text ?? ''); });
          const from = (p.from?.value?.[0]?.address ?? '').toLowerCase();
          const messageId = p.messageId ?? `<imap-${r.uid}-${Date.now()}@gmail>`;
          if (from === env('GMAIL_USER').toLowerCase() && (await isOwn(messageId))) { ownUids.push(r.uid); continue; }
          batch.push({ uid: r.uid, mail: { messageId, inReplyTo: p.inReplyTo ?? null, references: Array.isArray(p.references) ? p.references : p.references ? [p.references] : [], from, subject: p.subject ?? '', text: p.text ?? '', headers } });
        }
        if (ownUids.length) await client.messageFlagsAdd(ownUids, ['\\Seen'], { uid: true });
        // Different creators' replies are handled in parallel; one creator's messages stay in order.
        const groups = new Map<string, typeof batch>();
        for (const b of batch) {
          const key = (b.mail.subject.match(/\[(INV-[A-Za-z0-9_-]+)\]/i)?.[1] ?? b.mail.inReplyTo ?? b.mail.from).toLowerCase();
          (groups.get(key) ?? groups.set(key, []).get(key)!).push(b);
        }
        const queue = [...groups.values()];
        const worker = async () => {
          for (let g = queue.shift(); g; g = queue.shift()) {
            for (const b of g) await handle(b.mail);
            await client.messageFlagsAdd(g.map((b) => b.uid), ['\\Seen'], { uid: true });
          }
        };
        await Promise.all(Array.from({ length: Math.min(Number(env('INBOUND_CONCURRENCY', '4')), queue.length) }, worker));
        handled = batch.length;
      }
    } finally { lock.release(); }
  } catch (e) { await drop(client); throw e; }
  if (serverless()) await drop(client);
  return handled;
}
