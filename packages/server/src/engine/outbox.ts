import { randomUUID } from 'node:crypto';
import { rupeeFiguresInBody } from '@glowleaf/core';
import { prisma, type Db } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { env } from '../env.js';
import { emailMode, gmailConfigured } from '../settings.js';
import { sandboxTransport } from '../mail/sandbox.js';
import { gmailTransport } from '../mail/gmail.js';
import type { MailTransport } from '../mail/transport.js';

export const CREATOR_KINDS = ['invite', 'reminder', 'counter', 'agreement', 'confirmation', 'polite_no', 'clarify', 'clarify_close', 'holding', 'thanks'];
export const fromAddress = () => env('GMAIL_USER') || 'partnerships@glowleaf.local';
const domain = () => (env('GMAIL_USER').split('@')[1] || 'glowleaf.local');

export interface PlanInput {
  kind: string; campaignId?: string | null; invitationId?: string | null;
  to: string; subject: string; body: string; key: string;
}

/** Plan an email in the outbox. Idempotent: a repeated key returns null and plans nothing. */
export async function planEmail(db: Db, p: PlanInput): Promise<string | null> {
  if (await db.emailMessage.findUnique({ where: { idempotencyKey: p.key }, select: { id: true } })) return null;
  let inReplyTo: string | null = null;
  let refs: string[] = [];
  if (p.invitationId) {
    const thread = await db.emailMessage.findMany({ where: { invitationId: p.invitationId, folder: 'main' }, orderBy: { createdAt: 'asc' }, select: { messageId: true } });
    refs = thread.map((t) => t.messageId);
    inReplyTo = refs.length ? refs[refs.length - 1] : null;
  }
  const messageId = `<${randomUUID()}@${domain()}>`;
  const camp = p.campaignId ? await db.campaign.findUnique({ where: { id: p.campaignId }, select: { mode: true } }) : null;
  const mode = camp ? (camp.mode === 'test' ? 'sandbox' : 'gmail') : await emailMode();
  try {
    const m = await db.emailMessage.create({
      data: { direction: 'OUT', kind: p.kind, campaignId: p.campaignId ?? null, invitationId: p.invitationId ?? null, messageId, inReplyTo, refs, subject: p.subject, body: p.body, fromEmail: fromAddress(), toEmail: p.to, idempotencyKey: p.key, status: 'QUEUED', at: await clock.now(), mode },
    });
    return m.id;
  } catch (e: any) {
    if (e?.code === 'P2002') return null; // lost a race on the unique key: someone else planned it
    throw e;
  }
}

/** Send one planned email. Checks do-not-contact and the R6 fee cap at the point of sending. */
export async function dispatch(id: string): Promise<'SENT' | 'BLOCKED' | 'SKIPPED' | 'RETRY'> {
  const claimed = await prisma.emailMessage.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'SENDING' } });
  if (claimed.count === 0) return 'SKIPPED';
  const m = await prisma.emailMessage.findUniqueOrThrow({ where: { id } });
  const block = async (reason: string, type: string) => {
    await prisma.emailMessage.update({ where: { id }, data: { status: 'BLOCKED', blockReason: reason } });
    await audit('system', type, { subject: m.subject, to: m.toEmail, reason }, { campaignId: m.campaignId, invitationId: m.invitationId });
    return 'BLOCKED' as const;
  };
  if (CREATOR_KINDS.includes(m.kind)) {
    if (await prisma.doNotContact.findUnique({ where: { email: m.toEmail.toLowerCase() } })) return block('recipient is on the do-not-contact list', 'send_blocked_dnc');
    if (m.invitationId) {
      const inv = await prisma.invitation.findUnique({ where: { id: m.invitationId }, select: { maxFee: true } });
      if (inv) {
        const over = rupeeFiguresInBody(m.subject + '\n' + m.body).filter((n) => n > inv.maxFee);
        if (over.length) return block(`R6: email states ${over.join(', ')} which is above the approved maximum ${inv.maxFee}`, 'send_blocked_fee_cap');
      }
    }
  }
  let transport: MailTransport = sandboxTransport;
  if (m.mode === 'gmail') {
    if (!gmailConfigured()) { await prisma.emailMessage.update({ where: { id }, data: { status: 'QUEUED', blockReason: 'gmail not configured' } }); return 'RETRY'; }
    transport = gmailTransport;
  }
  try {
    await transport.send({ messageId: m.messageId, from: m.fromEmail, to: m.toEmail, subject: m.subject, body: m.body, inReplyTo: m.inReplyTo, references: m.refs });
  } catch (e) {
    await prisma.emailMessage.update({ where: { id }, data: { status: 'QUEUED', blockReason: `send error: ${(e as Error).message}` } });
    return 'RETRY';
  }
  await prisma.emailMessage.update({ where: { id }, data: { status: 'SENT', blockReason: null, at: await clock.now() } });
  return 'SENT';
}

export async function dispatchAll(ids: (string | null)[]) { for (const id of ids) if (id) await dispatch(id); }

/** Recovery after a crash/restart: retry QUEUED and stuck SENDING messages. */
export async function dispatchPending() {
  await prisma.emailMessage.updateMany({ where: { status: 'SENDING', createdAt: { lt: new Date(Date.now() - 120_000) } }, data: { status: 'QUEUED' } });
  const q = await prisma.emailMessage.findMany({ where: { direction: 'OUT', status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  await dispatchAll(q.map((x) => x.id));
}
