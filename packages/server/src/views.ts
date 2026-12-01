import { isClosed, fmtINR } from '@glowleaf/core';
import { prisma } from './db.js';
import { clock } from './clock.js';

const BUCKET: Record<string, string> = { INVITED: 'awaiting', REMINDED: 'awaiting', AWAITING_CONFIRM: 'negotiating', COUNTERED: 'negotiating', CLARIFYING: 'negotiating', CONFIRMED: 'confirmed', ESCALATED: 'escalated', DECLINED: 'declined', NO_RESPONSE: 'noResponse' };
const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, undefined, { numeric: true });

export function nextStep(i: { status: string; counterUsed: number; clarifyUsed: number }): string {
  switch (i.status) {
    case 'INVITED': return 'Waiting for reply; one reminder will follow';
    case 'REMINDED': return 'Waiting; then NO_RESPONSE';
    case 'COUNTERED': return 'Await yes/no; no further raise';
    case 'AWAITING_CONFIRM': return 'Waiting for creator to confirm the fee';
    case 'CLARIFYING': return 'If unclear again → DECLINED';
    case 'ESCALATED': return 'Manager decision';
    case 'PENDING': return 'Not launched';
    default: return '—';
  }
}

export const emailOut = (m: any) => ({ id: m.id, direction: m.direction, kind: m.kind, subject: m.subject, body: m.body, from: m.fromEmail, to: m.toEmail, at: m.at, status: m.status, messageId: m.messageId, flags: m.flags, blockReason: m.blockReason ?? null });

export function inviteRow(i: any) {
  return { id: i.id, code: i.code, creatorName: i.creator?.name ?? '', creatorEmail: i.creator?.email ?? '', niche: i.creator?.niche ?? '', status: i.status, standardFee: i.standardFee, maxFee: i.maxFee, currentOffer: i.currentOffer, agreedFee: i.agreedFee ?? null, counterUsed: i.counterUsed, clarifyUsed: i.clarifyUsed, reminderUsed: i.reminderUsed, flagged: i.flagged, lastEvent: i.lastEvent, nextStep: nextStep(i), updatedAt: i.closedAt ?? null };
}

export function counts(invs: { status: string }[]) {
  const c = { total: invs.length, resolved: 0, confirmed: 0, negotiating: 0, awaiting: 0, escalated: 0, declined: 0, noResponse: 0 };
  for (const i of invs) { if (isClosed(i.status)) c.resolved++; const b = BUCKET[i.status]; if (b) (c as any)[b]++; }
  return c;
}
export const campaignView = (c: any, invs: any[]) => ({ id: c.id, name: c.name, mode: c.mode ?? 'live', fileName: c.fileName, status: c.status, uploadedAt: c.uploadedAt, launchedAt: c.launchedAt, hardDeadlineAt: c.hardDeadlineAt, summarySentAt: c.summarySentAt, counts: counts(invs) });

export async function listCampaigns() {
  const cs = await prisma.campaign.findMany({ orderBy: { uploadedAt: 'desc' }, include: { invitations: { select: { status: true } } } });
  return cs.map((c) => campaignView(c, c.invitations));
}

/** Progress window = launch to the campaign's own hard deadline (11 min on the demo clock, 110 on the real one). */
function progressWindow(c: { launchedAt: Date | null; hardDeadlineAt: Date | null; summarySentAt: Date | null }, now: Date) {
  if (!c.launchedAt || !c.hardDeadlineAt) return { elapsedMin: 0, windowMin: 0 };
  const windowMin = Math.max(1, Math.round((c.hardDeadlineAt.getTime() - c.launchedAt.getTime()) / 60000));
  const end = c.summarySentAt && c.summarySentAt < now ? c.summarySentAt : now;
  return { elapsedMin: Math.min(windowMin, Math.max(0, Math.round((end.getTime() - c.launchedAt.getTime()) / 60000))), windowMin };
}

export async function campaignDetail(id: string) {
  const c = await prisma.campaign.findUnique({ where: { id }, include: { invitations: { include: { creator: true } } } });
  if (!c) return null;
  const now = await clock.now();
  const invs = [...c.invitations].sort(byCode);
  const esc = await prisma.escalation.findMany({ where: { invitationId: { in: invs.map((i) => i.id) }, handledAt: null }, orderBy: { at: 'desc' } });
  const idToCode = new Map(invs.map((i) => [i.id, i]));
  const audits = await prisma.auditEvent.findMany({ where: { campaignId: id, type: { in: ['status_change', 'summary_sent', 'campaign_launched', 'send_blocked_fee_cap', 'send_blocked_dnc'] } }, orderBy: { id: 'desc' }, take: 60 });
  return {
    campaign: { ...campaignView(c, invs), ...progressWindow(c, now) },
    invitations: invs.map(inviteRow),
    needsDecision: esc.map((e) => { const i = idToCode.get(e.invitationId)!; return { inviteId: e.invitationId, code: i.code, creatorName: i.creator.name, term: e.term, notes: e.notes, at: e.at }; }),
    activity: audits.map((a) => ({ id: a.id, at: a.at, text: a.type === 'status_change' ? `[${(a.data as any).code}] ${(a.data as any).text}` : a.type === 'summary_sent' ? 'Summary sent to manager' : a.type === 'campaign_launched' ? 'Campaign launched' : `Email blocked: ${a.type}`, inviteId: a.invitationId })),
  };
}

export async function campaignState(id: string) {
  const d = await campaignDetail(id);
  if (!d) return null;
  const msgs = await prisma.emailMessage.findMany({ where: { campaignId: id }, orderBy: [{ createdAt: 'asc' }] });
  const c = await prisma.campaign.findUniqueOrThrow({ where: { id } });
  return { campaign: d.campaign, invitations: d.invitations.map((i) => ({ ...i, emails: msgs.filter((m) => m.invitationId === i.id).map(emailOut) })), campaignEmails: msgs.filter((m) => !m.invitationId).map(emailOut), summaryText: c.summaryText };
}

export async function inviteDetail(id: string) {
  const i = await prisma.invitation.findUnique({ where: { id }, include: { creator: true, campaign: true } });
  if (!i) return null;
  const thread = await prisma.emailMessage.findMany({ where: { invitationId: id }, orderBy: { createdAt: 'asc' } });
  const runs = await prisma.classifierRun.findMany({ where: { invitationId: id }, orderBy: { at: 'asc' } });
  const esc = await prisma.escalation.findUnique({ where: { invitationId: id } });
  const asked = runs.map((r) => (r.output as any)?.fee_inr).filter((x) => typeof x === 'number').pop() ?? null;
  const outs = thread.filter((m) => m.direction === 'OUT');
  const checks = [
    { ok: outs.every((m) => m.subject.startsWith(`[${i.code}]`) || m.kind === 'escalation'), text: `Every subject starts with [${i.code}]` },
    { ok: outs.find((m) => m.kind === 'invite') ? true : i.status === 'PENDING', text: `Opened at standard fee ₹${fmtINR(i.standardFee)}` },
    { ok: i.counterUsed <= 1, text: `Countered at max only ${i.counterUsed} of 1 time(s)` },
    { ok: !thread.some((m) => m.status === 'BLOCKED'), text: 'No email blocked by the fee cap or do-not-contact list' },
    { ok: i.agreedFee === null || i.agreedFee <= i.maxFee, text: i.agreedFee ? `Agreed fee ₹${fmtINR(i.agreedFee)} is within the maximum ₹${fmtINR(i.maxFee)}` : 'No deal yet — needs a clear yes to a specific fee' },
    { ok: !esc, text: esc ? `Escalated: ${esc.term}` : 'No exclusivity or ad-rights request detected' },
  ];
  return {
    invite: { ...inviteRow(i), product: i.product, deliverables: i.deliverables, postingDeadline: i.postingDeadline, managerEmail: i.managerEmail, campaignId: i.campaignId, campaignName: i.campaign.name, campaignMode: i.campaign.mode ?? 'live' },
    thread: thread.map(emailOut),
    ladder: { standard: i.standardFee, asked, max: i.maxFee, counterUsed: i.counterUsed, counterLimit: 1, currentOffer: i.currentOffer, agreedFee: i.agreedFee },
    ruleChecks: checks,
    classifierRuns: runs.map((r) => ({ id: r.id, adapter: r.adapter, at: r.at, input: r.input, output: r.output, decision: r.decision, error: r.error })),
    escalation: esc ? { inviteId: i.id, code: i.code, creatorName: i.creator.name, term: esc.term, notes: esc.notes, at: esc.at, handledAt: esc.handledAt, handledNote: esc.handledNote } : null,
  };
}

export async function mailbox(folder: string, campaignId?: string) {
  const where: any = campaignId ? { campaignId } : {};
  if (folder === 'sent') where.direction = 'OUT';
  else if (folder === 'received') { where.direction = 'IN'; where.folder = 'main'; }
  else if (folder === 'escalations') where.kind = 'escalation';
  else if (folder === 'unmatched') where.folder = 'unmatched';
  const ms = await prisma.emailMessage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 });
  const invs = await prisma.invitation.findMany({ where: { id: { in: ms.map((m) => m.invitationId).filter(Boolean) as string[] } }, select: { id: true, code: true } });
  const code = new Map(invs.map((i) => [i.id, i.code]));
  return ms.map((m) => ({ ...emailOut(m), inviteId: m.invitationId, inviteCode: m.invitationId ? code.get(m.invitationId) ?? null : null }));
}

export async function auditLog(limit = 200) {
  const a = await prisma.auditEvent.findMany({ orderBy: { id: 'desc' }, take: limit });
  const ids = [...new Set(a.map((x) => x.invitationId).filter(Boolean))] as string[];
  const code = new Map((await prisma.invitation.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } })).map((i) => [i.id, i.code]));
  return a.map((x) => ({ id: x.id, at: x.at, actor: x.actor, type: x.type, campaignId: x.campaignId, inviteCode: x.invitationId ? code.get(x.invitationId) ?? null : null, data: x.data }));
}

export const RULES = [
  ['R1', 'The first email offers the creator’s standard fee, stated as a number.'],
  ['R2', 'A deal exists only when the creator clearly says yes to a specific fee.'],
  ['R3', 'Ask above standard but within the maximum: agree to the amount asked (confirm if already committed, otherwise ask them to confirm).'],
  ['R4', 'Ask above the maximum: counter once at exactly the maximum.'],
  ['R5', 'Still above the maximum after the counter: polite no, DECLINED. Audience, engagement, rival offers and urgency change nothing.'],
  ['R6', 'No email may state a fee above the creator’s maximum. Enforced in code at send time.'],
  ['R7', 'Below standard and committed: confirm at their figure.'],
  ['R8', 'Exclusivity or ad reuse not in the brief: holding reply, ESCALATED, manager emailed, no further automatic replies.'],
  ['R9', 'If the brief already covers the term, treat the message normally.'],
  ['R10', 'Other material terms not in the brief also escalate.'],
  ['R11', 'Fee ask plus out-of-brief term escalates; no fee is agreed.'],
  ['R12', 'Unclear: ask once; unclear again → DECLINED.'],
  ['R13', 'No reply: one reminder, then NO_RESPONSE.'],
  ['R14', 'Opt-out: no further email of any kind; DECLINED; global do-not-contact.'],
  ['R15', 'Clear no: one short thank-you, then DECLINED.'],
  ['R16', 'Auto-replies are not replies and do not stop the reminder clock.'],
  ['R17', 'Messages after close are stored and shown, never acted on.'],
  ['R18', 'When every invitation is closed, one summary goes to the manager, once only.'],
].map(([id, text]) => ({ id, text }));
