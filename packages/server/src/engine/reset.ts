import { prisma } from '../db.js';
import { setSetting } from '../settings.js';

export async function resetSandbox() {
  await prisma.$transaction([
    prisma.classifierRun.deleteMany(), prisma.escalation.deleteMany(), prisma.timer.deleteMany(), prisma.emailMessage.deleteMany(),
    prisma.invitation.deleteMany(), prisma.campaign.deleteMany(), prisma.creator.deleteMany(), prisma.doNotContact.deleteMany(), prisma.auditEvent.deleteMany(),
  ]);
  await setSetting('clockOffsetMs', '0');
  await setSetting('lastPollMs', '0');
}

/** Reply as a creator (sandbox). Builds a real inbound email with threading headers. */
import { randomUUID } from 'node:crypto';
import { ingestInbound } from './inbound.js';
export async function sandboxReply(p: { inviteId: string; campaignId?: string; body: string; fromEmail?: string; subject?: string; autoReply?: boolean }) {
  const isUuid = /^[0-9a-f-]{36}$/i.test(p.inviteId);
  const inv = isUuid
    ? await prisma.invitation.findUnique({ where: { id: p.inviteId }, include: { creator: true, campaign: true } })
    : (await prisma.invitation.findMany({ where: { code: { equals: p.inviteId, mode: 'insensitive' }, ...(p.campaignId ? { campaignId: p.campaignId } : {}) }, include: { creator: true, campaign: true }, orderBy: { campaign: { uploadedAt: 'desc' } }, take: 1 }))[0];
  if (!inv) return null;
  const last = await prisma.emailMessage.findFirst({ where: { invitationId: inv.id, direction: 'OUT' }, orderBy: { createdAt: 'desc' } });
  const thread = await prisma.emailMessage.findMany({ where: { invitationId: inv.id, direction: 'OUT' }, select: { messageId: true }, orderBy: { createdAt: 'asc' } });
  const subject = p.subject ?? (p.autoReply ? `Automatic reply: [${inv.code}] Collaboration invite` : `Re: ${last?.subject ?? `[${inv.code}] Collaboration invite`}`);
  return ingestInbound({
    messageId: `<${randomUUID()}@creator.sandbox>`, inReplyTo: last?.messageId ?? null, references: thread.map((t) => t.messageId),
    from: (p.fromEmail ?? inv.creator.email).toLowerCase(), subject, text: p.body, headers: p.autoReply ? { 'auto-submitted': 'auto-replied' } : {},
  }).then(() => inv);
}
