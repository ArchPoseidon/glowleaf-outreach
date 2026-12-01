import { prisma } from '../db.js';
import { getSetting, setSetting } from '../settings.js';

export class SandboxRefused extends Error {}

/**
 * Wipes TEST campaigns and everything that belongs to them. Live campaigns (real email) are never touched, so the public reset endpoint is safe
 * on a deployment that also runs real campaigns.
 */
export async function resetSandbox() {
  const test = await prisma.campaign.findMany({ where: { mode: 'test' }, select: { id: true } });
  const ids = test.map((c) => c.id);
  const invs = await prisma.invitation.findMany({ where: { campaignId: { in: ids } }, select: { id: true, creatorId: true } });
  const invIds = invs.map((i) => i.id);
  await prisma.$transaction([
    prisma.classifierRun.deleteMany({ where: { invitationId: { in: invIds } } }),
    prisma.escalation.deleteMany({ where: { invitationId: { in: invIds } } }),
    prisma.timer.deleteMany({ where: { campaignId: { in: ids } } }),
    prisma.emailMessage.deleteMany({ where: { OR: [{ campaignId: { in: ids } }, { mode: 'sandbox', campaignId: null }] } }),
    prisma.auditEvent.deleteMany({ where: { OR: [{ campaignId: { in: ids } }, { invitationId: { in: invIds } }] } }),
    prisma.invitation.deleteMany({ where: { campaignId: { in: ids } } }),
    prisma.campaign.deleteMany({ where: { id: { in: ids } } }),
  ]);
  // Opt-outs recorded during test campaigns go with them, as do entries added by hand with no invitation (real opt-outs always carry their invitation). Opt-outs from live campaigns stay.
  const liveInvs = (await prisma.invitation.findMany({ select: { id: true } })).map((i) => i.id);
  await prisma.doNotContact.deleteMany({ where: { OR: [{ invitationId: { in: invIds } }, { invitationId: null }, { invitationId: { notIn: liveInvs } }] } });
  const orphans = await prisma.creator.findMany({ where: { invitations: { none: {} } }, select: { id: true } });
  if (orphans.length) await prisma.creator.deleteMany({ where: { id: { in: orphans.map((o) => o.id) } } });
  await setSetting('testClockOffsetMin', '0');
  await setSetting('lastPollMs', '0');
}

/**
 * Moves test campaigns forward in time without touching the shared clock (live campaigns keep real time): every unfired timer,
 * launch time and hard deadline of a test campaign shifts earlier by the same amount, so elapsed time and the window stay consistent.
 */
export async function advanceTestClock(minutes: number) {
  const ms = minutes * 60_000;
  const test = await prisma.campaign.findMany({ where: { mode: 'test', status: { in: ['READY', 'LIVE'] } }, select: { id: true, launchedAt: true, hardDeadlineAt: true } });
  const ids = test.map((c) => c.id);
  await prisma.$transaction([
    ...test.map((c) => prisma.campaign.update({ where: { id: c.id }, data: { ...(c.launchedAt ? { launchedAt: new Date(c.launchedAt.getTime() - ms) } : {}), ...(c.hardDeadlineAt ? { hardDeadlineAt: new Date(c.hardDeadlineAt.getTime() - ms) } : {}) } })),
  ]);
  const timers = await prisma.timer.findMany({ where: { campaignId: { in: ids }, firedAt: null }, select: { id: true, dueAt: true } });
  for (let i = 0; i < timers.length; i += 50) await prisma.$transaction(timers.slice(i, i + 50).map((t) => prisma.timer.update({ where: { id: t.id }, data: { dueAt: new Date(t.dueAt.getTime() - ms) } })));
  const total = Number(await getSetting('testClockOffsetMin', '0')) + minutes;
  await setSetting('testClockOffsetMin', String(total));
  return total;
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
  if (inv.campaign.mode !== 'test') throw new SandboxRefused('This campaign sends real email, so simulated replies are disabled for it. Reply by email from the creator\'s inbox, or upload the roster with ?mode=test to run a test campaign.');
  const last = await prisma.emailMessage.findFirst({ where: { invitationId: inv.id, direction: 'OUT' }, orderBy: { createdAt: 'desc' } });
  const thread = await prisma.emailMessage.findMany({ where: { invitationId: inv.id, direction: 'OUT' }, select: { messageId: true }, orderBy: { createdAt: 'asc' } });
  const subject = p.subject ?? (p.autoReply ? `Automatic reply: [${inv.code}] Collaboration invite` : `Re: ${last?.subject ?? `[${inv.code}] Collaboration invite`}`);
  return ingestInbound({
    messageId: `<${randomUUID()}@creator.sandbox>`, inReplyTo: last?.messageId ?? null, references: thread.map((t) => t.messageId),
    from: (p.fromEmail ?? inv.creator.email).toLowerCase(), subject, text: p.body, headers: p.autoReply ? { 'auto-submitted': 'auto-replied' } : {},
  }).then(() => inv);
}
