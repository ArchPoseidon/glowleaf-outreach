import { cleanReply, looksAutoReply, guard, decide, stubClassifier, type InviteState, type ReplyClassifier, type Status } from '@glowleaf/core';
import { prisma } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { classifierName } from '../settings.js';
import { geminiClassifier } from '../classifier-gemini.js';
import { applyEvent } from './invitations.js';
import { isClosed } from '@glowleaf/core';

export interface InboundIn { messageId: string; inReplyTo: string | null; references: string[]; from: string; subject: string; text: string; headers?: Record<string, string> }

let override: ReplyClassifier | null = null;
export const setClassifierOverride = (c: ReplyClassifier | null) => { override = c; };
export function getClassifier(): ReplyClassifier {
  if (override) return override;
  return classifierName() === 'gemini' ? geminiClassifier() : stubClassifier;
}

/** Match order: In-Reply-To/References headers, then [INV-xxx] in the subject, then sender vs open invitations. */
async function matchInvitation(m: InboundIn): Promise<{ id: string; how: string } | null> {
  const ids = [m.inReplyTo, ...m.references].filter(Boolean) as string[];
  if (ids.length) {
    const hit = await prisma.emailMessage.findFirst({ where: { messageId: { in: ids }, invitationId: { not: null } }, select: { invitationId: true } });
    if (hit?.invitationId) return { id: hit.invitationId, how: 'headers' };
  }
  const code = m.subject.match(/\[(INV-[A-Za-z0-9_-]+)\]/i)?.[1];
  if (code) {
    let c = await prisma.invitation.findMany({ where: { code: { equals: code, mode: 'insensitive' } }, include: { creator: true } });
    if (c.length > 1) c = c.filter((i) => i.creator.email.toLowerCase() === m.from.toLowerCase());
    if (c.length > 1) c = c.filter((i) => !isClosed(i.status));
    if (c.length === 1) return { id: c[0].id, how: 'subject' };
  }
  const open = await prisma.invitation.findMany({ where: { creator: { email: { equals: m.from, mode: 'insensitive' } }, status: { in: ['INVITED', 'REMINDED', 'AWAITING_CONFIRM', 'COUNTERED', 'CLARIFYING'] } } });
  if (open.length === 1) return { id: open[0].id, how: 'sender' };
  return null;
}

/** Store an inbound email (once), match it, and act on it. */
export async function ingestInbound(m: InboundIn): Promise<{ matched: boolean; messageDbId: string | null; duplicate: boolean }> {
  if (await prisma.emailMessage.findUnique({ where: { messageId: m.messageId } })) return { matched: false, messageDbId: null, duplicate: true };
  const hit = await matchInvitation(m);
  const inv = hit ? await prisma.invitation.findUnique({ where: { id: hit.id }, include: { creator: true } }) : null;
  const flags: string[] = [];
  if (inv && inv.creator.email.toLowerCase() !== m.from.toLowerCase()) flags.push('sender-mismatch');
  if (hit) flags.push(`matched-by-${hit.how}`);
  const row = await prisma.emailMessage.create({
    data: {
      direction: 'IN', kind: 'inbound', campaignId: inv?.campaignId ?? null, invitationId: inv?.id ?? null, messageId: m.messageId, inReplyTo: m.inReplyTo, refs: m.references,
      subject: m.subject, body: m.text, fromEmail: m.from, toEmail: '', status: 'RECEIVED', folder: inv ? 'main' : 'unmatched', flags, at: await clock.now(), mode: 'sandbox',
    },
  });
  if (!inv) { await audit('system', 'inbound_unmatched', { from: m.from, subject: m.subject }); return { matched: false, messageDbId: row.id, duplicate: false }; }
  if (flags.includes('sender-mismatch')) {
    await prisma.invitation.update({ where: { id: inv.id }, data: { flagged: true, flagReason: `Reply came from ${m.from}, not ${inv.creator.email}` } });
  }
  await processInbound(row.id, m.headers ?? {});
  return { matched: true, messageDbId: row.id, duplicate: false };
}

export async function processInbound(messageDbId: string, headers: Record<string, string> = {}) {
  const claim = await prisma.emailMessage.updateMany({ where: { id: messageDbId, processedAt: null }, data: { processedAt: await clock.now() } });
  if (claim.count === 0) return;
  const msg = await prisma.emailMessage.findUniqueOrThrow({ where: { id: messageDbId } });
  if (!msg.invitationId) return;
  const inv = await prisma.invitation.findUniqueOrThrow({ where: { id: msg.invitationId } });
  if (isClosed(inv.status)) { // R17: stored and shown, never acted on
    await audit('system', 'late_message_stored', { from: msg.fromEmail, status: inv.status }, { campaignId: inv.campaignId, invitationId: inv.id });
    await applyEvent(inv.id, { type: 'MESSAGE' }, { actor: 'creator' });
    return;
  }
  const cleaned = cleanReply(msg.body);
  const lastOut = await prisma.emailMessage.findFirst({ where: { invitationId: inv.id, direction: 'OUT' }, orderBy: { createdAt: 'desc' } });
  const input = { cleanedBody: cleaned, lastEmail: lastOut?.body ?? '', offeredFee: inv.currentOffer, brief: inv.deliverables };
  const state: InviteState = { status: inv.status as Status, standardFee: inv.standardFee, maxFee: inv.maxFee, currentOffer: inv.currentOffer, pendingFee: inv.pendingFee, agreedFee: inv.agreedFee, counterUsed: inv.counterUsed, clarifyUsed: inv.clarifyUsed, reminderUsed: inv.reminderUsed };
  const isAuto = looksAutoReply(msg.subject, cleaned, headers);
  const classifier = getClassifier();
  let output: unknown = null;
  let error: string | null = null;
  let cls = null as ReturnType<typeof guard>['c'];
  let gnote = 'auto-reply: classifier skipped';
  if (!isAuto) {
    try { output = await classifier.classify(input); const g = guard(output, cleaned); cls = g.c; gnote = g.note; }
    catch (e) {
      error = (e as Error).message; gnote = `classifier error -> unclear: ${error}`;
      await prisma.invitation.update({ where: { id: inv.id }, data: { flagged: true, flagReason: `Classifier error: ${error}` } });
    }
  }
  const d = decide(state, cls, { isAuto, brief: inv.deliverables });
  await prisma.classifierRun.create({
    data: { invitationId: inv.id, messageId: messageDbId, adapter: classifier.name, input: { ...input, rawBody: msg.body, subject: msg.subject } as any, output: (output ?? undefined) as any, decision: { event: d.event, note: `${gnote}; ${d.note}` } as any, error, at: await clock.now() },
  });
  await applyEvent(inv.id, d.event, { actor: 'creator', inbound: { id: messageDbId, from: msg.fromEmail, body: cleaned } });
}
