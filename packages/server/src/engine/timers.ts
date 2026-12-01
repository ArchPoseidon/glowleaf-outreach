import { prisma } from '../db.js';
import { env } from '../env.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { emailMode, gmailConfigured, getSetting, setSetting } from '../settings.js';
import { pollGmail } from '../mail/gmail.js';
import { dispatchPending } from './outbox.js';
import { applyEvent } from './invitations.js';
import { ingestInbound } from './inbound.js';
import { maybeSendSummary } from './summary.js';
import { isClosed } from '@glowleaf/core';

async function fire(t: { id: string; kind: string; campaignId: string; invitationId: string | null; dueAt: Date }) {
  const claim = await prisma.timer.updateMany({ where: { id: t.id, firedAt: null }, data: { firedAt: await clock.now() } });
  if (claim.count === 0) return; // another process fired it
  if (t.kind === 'DEADLINE') {
    const open = await prisma.invitation.findMany({ where: { campaignId: t.campaignId } });
    for (const inv of open) if (!isClosed(inv.status)) await applyEvent(inv.id, { type: 'DEADLINE' }, { actor: 'timer' });
    await audit('timer', 'deadline_reached', {}, { campaignId: t.campaignId });
  } else if (t.invitationId) {
    await applyEvent(t.invitationId, { type: t.kind === 'REMINDER' ? 'REMINDER_DUE' : 'NO_RESPONSE_DUE' }, { actor: 'timer', timerDueAt: t.dueAt });
  }
  await maybeSendSummary(t.campaignId);
}

/** One worker tick: retry unsent mail, fire due timers (in due order), poll Gmail, check summaries. */
export async function tick(): Promise<void> {
  await dispatchPending();
  for (let i = 0; i < 50; i++) {
    const due = await prisma.timer.findMany({ where: { firedAt: null, dueAt: { lte: await clock.now() } }, orderBy: { dueAt: 'asc' }, take: 20 });
    if (!due.length) break;
    for (const t of due) await fire(t);
  }
  if ((await emailMode()) === 'gmail' && gmailConfigured()) {
    const last = Number(await getSetting('lastPollMs', '0'));
    if (Date.now() - last >= Number(env('POLL_MS', '5000'))) {
      await setSetting('lastPollMs', String(Date.now()));
      // Cut-off: never read mail that was in the inbox before Gmail mode was switched on.
      let since = await getSetting('gmailSince', '');
      if (!since) { since = new Date().toISOString(); await setSetting('gmailSince', since); }
      const pollStart = Date.now();
      try { const n = await pollGmail(async (m) => { await ingestInbound(m); }, new Date(since), async (id) => !!(await prisma.emailMessage.findFirst({ where: { messageId: id, direction: 'OUT' }, select: { id: true } }))); if (n && env('DEBUG_POLL')) console.log(`[poll] ${n} new message(s) handled in ${Date.now() - pollStart}ms`); }
      catch (e) { await audit('system', 'imap_poll_failed', { error: (e as Error).message }); }
    }
  }
  for (const c of await prisma.campaign.findMany({ where: { status: 'LIVE' }, select: { id: true } })) await maybeSendSummary(c.id);
}
