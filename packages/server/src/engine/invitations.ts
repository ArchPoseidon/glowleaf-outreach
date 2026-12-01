import { next, initialState, isClosed, renderCreatorEmail, renderEscalation, fmtINR, type InviteEvent, type InviteState, type Status } from '@glowleaf/core';
import { prisma } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { env } from '../env.js';
import { timing } from '../settings.js';
import { planEmail, dispatchAll } from './outbox.js';
import { composeOpening } from '../composer.js';
import { maybeSendSummary } from './summary.js';

export const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const inr = (n: number) => `₹${fmtINR(n)}`;

function describe(e: InviteEvent, s: InviteState): string {
  switch (e.type) {
    case 'LAUNCH': return `Invite sent at ${inr(s.standardFee)}`;
    case 'YES': return `Said yes to ${inr(s.agreedFee ?? s.currentOffer)}`;
    case 'ASK_FEE': return e.amount > s.maxFee ? (s.status === 'COUNTERED' ? `Asked ${inr(e.amount)}; countered at max once` : `Asked ${inr(e.amount)} above max; declined`) : e.commits ? `Committed to ${inr(e.amount)}` : `Asked ${inr(e.amount)}, within max; asked to confirm`;
    case 'UNCLEAR': return s.status === 'DECLINED' ? 'Unclear twice; closed' : 'Unclear reply; clarification asked';
    case 'OUT_OF_BRIEF': return `Raised ${e.terms.join(', ')} (not in brief)`;
    case 'NO': return 'Said no';
    case 'OPT_OUT': return 'Asked not to be emailed; opted out';
    case 'REMINDER_DUE': return 'Reminder sent';
    case 'NO_RESPONSE_DUE': return 'No response after reminder';
    case 'DEADLINE': return 'Hard deadline reached';
    case 'AUTO_REPLY': return 'Auto-reply ignored';
    default: return 'Message stored';
  }
}

const toState = (x: any): InviteState => ({ status: x.status as Status, standardFee: x.standardFee, maxFee: x.maxFee, currentOffer: x.currentOffer, pendingFee: x.pendingFee, agreedFee: x.agreedFee, counterUsed: x.counterUsed, clarifyUsed: x.clarifyUsed, reminderUsed: x.reminderUsed });

export interface EventCtx { actor: string; inbound?: { id: string; from: string; body: string }; timerDueAt?: Date }

/** Applies one event to one invitation in a transaction, then dispatches planned emails. */
export async function applyEvent(invitationId: string, event: InviteEvent, ctx: EventCtx): Promise<{ status: Status; changed: boolean }> {
  const now = await clock.now();
  const tm = await timing();
  const planned: (string | null)[] = [];
  let campaignId = '';
  // Human-voice openings for replies to a creator's message, written before the transaction so no row is locked while the model writes.
  const openings: Partial<Record<string, string>> = {};
  if (ctx.inbound?.body) {
    const pre = await prisma.invitation.findUnique({ where: { id: invitationId }, include: { creator: true, campaign: true } });
    if (pre && !isClosed(pre.status)) {
      const kinds = [...new Set(next(toState(pre), event).actions.flatMap((a) => (a.type === 'SEND' && a.template !== 'invite' && a.template !== 'reminder' ? [a.template] : [])))];
      const got = await Promise.all(kinds.map(async (k) => [k, await composeOpening({ kind: k, creatorName: pre.creator.name, creatorMessage: ctx.inbound!.body, campaign: pre.campaign.name })] as const));
      for (const [k, o] of got) if (o) openings[k] = o;
    }
  }
  let result: { status: Status; changed: boolean } = { status: 'PENDING', changed: false };
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invitation" WHERE id = ${invitationId} FOR UPDATE`;
    const inv = await tx.invitation.findUniqueOrThrow({ where: { id: invitationId }, include: { creator: true, campaign: true } });
    campaignId = inv.campaignId;
    const s0: InviteState = toState(inv);
    const { state: s1, actions } = next(s0, event);
    const meaningful = actions.some((a) => a.type !== 'STORE_ONLY') || s1.status !== s0.status;
    result = { status: s1.status, changed: meaningful };
    if (!meaningful) {
      await audit(ctx.actor, 'event_ignored', { event, status: s0.status, stored: actions.some((a) => a.type === 'STORE_ONLY') }, { campaignId, invitationId }, tx);
      return;
    }
    const ctxT = { code: inv.code, creatorName: inv.creator.name, product: inv.product, deliverables: inv.deliverables, deadline: fmtDate(inv.postingDeadline), campaign: inv.campaign.name, terms: event.type === 'OUT_OF_BRIEF' ? event.terms : undefined };
    for (const a of actions) {
      if (a.type === 'SEND') {
        const { subject, body } = renderCreatorEmail(a.template, { ...ctxT, fee: a.fee, opening: openings[a.template] });
        const key = `${inv.id}:${a.template}` + (a.template === 'agreement' ? `:${ctx.inbound?.id ?? now.getTime()}` : '');
        planned.push(await planEmail(tx, { kind: a.template, campaignId, invitationId, to: inv.creator.email, subject, body, key }));
      } else if (a.type === 'ESCALATE') {
        await tx.escalation.upsert({ where: { invitationId }, create: { invitationId, term: a.terms.join(', '), notes: a.notes, managerEmail: inv.managerEmail, at: now }, update: {} });
        const m = renderEscalation({ code: inv.code, creatorName: inv.creator.name, creatorEmail: inv.creator.email, campaign: inv.campaign.name, product: inv.product, terms: a.terms, notes: a.notes, message: ctx.inbound?.body ?? '', appUrl: env('APP_URL', 'http://localhost:5173'), inviteId: inv.id });
        planned.push(await planEmail(tx, { kind: 'escalation', campaignId, invitationId, to: inv.managerEmail, subject: m.subject, body: m.body, key: `${inv.id}:escalation` }));
      } else if (a.type === 'ADD_DNC') {
        for (const email of new Set([inv.creator.email.toLowerCase(), (ctx.inbound?.from ?? '').toLowerCase()].filter(Boolean))) {
          await tx.doNotContact.upsert({ where: { email }, create: { email, reason: 'asked not to be emailed', invitationId, at: now }, update: {} });
        }
      } else if (a.type === 'SCHEDULE_REMINDER') {
        await tx.timer.create({ data: { kind: 'REMINDER', campaignId, invitationId, dueAt: new Date(now.getTime() + tm.reminderMin * 60_000) } });
      } else if (a.type === 'SCHEDULE_NO_RESPONSE') {
        await tx.timer.create({ data: { kind: 'NO_RESPONSE', campaignId, invitationId, dueAt: new Date((ctx.timerDueAt ?? now).getTime() + tm.noResponseMin * 60_000) } });
      }
    }
    await tx.invitation.update({
      where: { id: invitationId },
      data: { status: s1.status, currentOffer: s1.currentOffer, pendingFee: s1.pendingFee, agreedFee: s1.agreedFee, counterUsed: s1.counterUsed, clarifyUsed: s1.clarifyUsed, reminderUsed: s1.reminderUsed, lastEvent: describe(event, s1), closedAt: isClosed(s1.status) ? now : null },
    });
    await audit(ctx.actor, 'status_change', { from: s0.status, to: s1.status, event, text: describe(event, s1), code: inv.code }, { campaignId, invitationId }, tx);
  }, { timeout: 30_000 });
  await dispatchAll(planned);
  if (campaignId) await maybeSendSummary(campaignId);
  return result;
}

export { initialState };
