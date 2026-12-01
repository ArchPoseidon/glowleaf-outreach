// Every email containing a fee is built here; the number is inserted by code, never by a model.
import { fmtINR } from './amounts.js';
import type { Template } from './stateMachine.js';

export interface TemplateCtx {
  code: string;
  creatorName: string;
  product: string;
  deliverables: string;
  deadline: string; // human date
  campaign?: string; // campaign name, shown in the opening line and the offer block
  fee?: number;
  terms?: string[]; // out-of-brief terms raised (holding reply only); wording chosen by code, never a model
}
const SIGN = '\n\nWarm regards,\nGlowleaf Partnerships';
const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
const inr = (n: number) => `₹${fmtINR(n)}`;

export const INVITE_SUBJECT = (code: string, product: string) => `[${code}] Collaboration invite: ${product}`;
export const REPLY_SUBJECT = (code: string, product: string) => `[${code}] Re: Collaboration invite: ${product}`;

/** A short, scannable summary of the offer. Used in the invite and wherever a creator may need the details again. */
function offerBlock(c: TemplateCtx, fee: string, heading = 'The offer'): string {
  return [
    heading,
    ...(c.campaign ? [`• Campaign: ${c.campaign}`] : []),
    ...(c.product && c.product !== c.campaign ? [`• Product: ${c.product}`] : []),
    `• Deliverables: ${c.deliverables}`,
    `• Posting deadline: ${c.deadline}`,
    ...(fee ? [`• Fee: ${fee}`] : []),
  ].join('\n');
}

const TOPIC: Record<string, string> = {
  exclusivity: 'exclusivity',
  ad_usage_rights: 'using your content in ads',
  other: 'the additional terms you mentioned',
};
function topicPhrase(terms: string[] = []): string {
  const names = [...new Set(terms.map((t) => TOPIC[t] ?? TOPIC.other))];
  if (names.length === 0) return 'your message';
  if (names.length === 1) return names[0] === TOPIC.other ? names[0] : `your question about ${names[0]}`;
  return `your questions about ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function renderCreatorEmail(t: Template, c: TemplateCtx): { subject: string; body: string } {
  const f = first(c.creatorName);
  const fee = c.fee !== undefined ? inr(c.fee) : '';
  const camp = c.campaign ? `our ${c.campaign} campaign` : `our ${c.product} campaign`;
  const subject = t === 'invite' ? INVITE_SUBJECT(c.code, c.product) : REPLY_SUBJECT(c.code, c.product);
  let body: string;
  switch (t) {
    case 'invite':
      body = `Hi ${f},\n\nWe're putting together ${camp} at Glowleaf and we'd love you to be part of it.\n\n${offerBlock(c, fee, 'What we have in mind')}\n\nHow to reply\nIf this works for you, just reply "yes". If you'd like a different fee, tell us the amount. Questions are welcome too.${SIGN}`;
      break;
    case 'confirmation':
      body = `Hi ${f},\n\nWonderful, it's confirmed! We're delighted to have you on ${camp}.\n\n${offerBlock(c, fee, 'Confirmed details')}\n\nOur team will share next steps shortly.${SIGN}`;
      break;
    case 'agreement':
      body = `Hi ${f},\n\nThanks for coming back to us. We're happy to agree to ${fee} for ${c.deliverables} on ${c.product}.\n\nCould you reply "yes" to confirm? Once we have your yes, it's locked in.${SIGN}`;
      break;
    case 'counter':
      body = `Hi ${f},\n\nThanks for your reply, and for being open to working with us. We've gone back to the team: the most we can offer for ${camp} is ${fee}, for ${c.deliverables}.\n\nWould that work for you? Just reply "yes" to confirm.${SIGN}`;
      break;
    case 'polite_no':
      body = `Hi ${f},\n\nThank you for considering us and for being so clear about what you need. Unfortunately we can't go beyond our approved budget for this campaign, so we won't be able to take this forward this time.\n\nWe'd love to work with you in the future.${SIGN}`;
      break;
    case 'clarify':
      body = `Hi ${f},\n\nThanks for your reply. I want to make sure I've understood it correctly. To recap:\n\n${offerBlock(c, fee, 'Our offer')}\n\nCould you tell us which of these suits you? A quick "yes", "no", or the fee you'd prefer is all we need.${SIGN}`;
      break;
    case 'clarify_close':
      body = `Hi ${f},\n\nThanks for getting back to us. As we haven't been able to confirm the details, we'll close this invitation for now.\n\nPlease do reach out if anything changes.${SIGN}`;
      break;
    case 'holding':
      body = `Hi ${f},\n\nThanks for your message. I've passed this to the team, who will come back to you.${c.terms?.length ? `\n\n(That covers ${topicPhrase(c.terms)}. We haven't agreed anything yet, and nothing is changed until the team replies.)` : ''}${SIGN}`;
      break;
    case 'thanks':
      body = `Hi ${f},\n\nThanks for letting us know. We completely understand and hope to work together another time.${SIGN}`;
      break;
    case 'reminder':
      body = `Hi ${f},\n\nA quick nudge on our invitation to collaborate on ${camp}.\n\n${offerBlock(c, fee, 'As a reminder')}\n\nIf it works for you, just reply "yes", or tell us if you'd prefer a different fee.${SIGN}`;
      break;
  }
  return { subject, body };
}

export function renderEscalation(p: { code: string; creatorName: string; creatorEmail: string; campaign: string; product: string; terms: string[]; notes: string; message: string; appUrl: string; inviteId: string }) {
  return {
    subject: `ESCALATION [${p.code}]`,
    body: `${p.creatorName} (${p.creatorEmail}) raised something outside the brief for ${p.campaign} / ${p.product}.\n\nTerm(s): ${p.terms.join(', ')}\nNotes: ${p.notes || '-'}\n\nTheir message:\n"${p.message.slice(0, 800)}"\n\nWe sent a neutral holding reply and agreed nothing. Automatic replies on this invitation are now off, so please reply to the creator directly.\nOpen in app: ${p.appUrl}/invites/${p.inviteId}${SIGN}`,
  };
}

export const SUMMARY_SUBJECT = 'Creator outreach summary';
export const ROSTER_ERROR_SUBJECT = '[ROSTER-ERROR] Roster problems: nothing sent to creators';

export interface SummaryRow { code: string; status: string; fee: number | null }
export function summaryLines(rows: SummaryRow[]): string {
  return [...rows]
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    .map((r) => `${r.code} | ${r.status} | ${r.status === 'CONFIRMED' && r.fee !== null ? Math.round(r.fee) : '-'}`)
    .join('\n');
}
