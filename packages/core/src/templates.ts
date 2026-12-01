// Every email containing a fee is built here; the number is inserted by code, never by a model.
import { fmtINR } from './amounts.js';
import type { Template } from './stateMachine.js';

export interface TemplateCtx {
  code: string;
  creatorName: string;
  product: string;
  deliverables: string;
  deadline: string; // human date
  fee?: number;
}
const SIGN = '\n\nWarm regards,\nGlowleaf Partnerships';
const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
const inr = (n: number) => `₹${fmtINR(n)}`;

export const INVITE_SUBJECT = (code: string, product: string) => `[${code}] Collaboration invite: ${product}`;
export const REPLY_SUBJECT = (code: string, product: string) => `[${code}] Re: Collaboration invite: ${product}`;

export function renderCreatorEmail(t: Template, c: TemplateCtx): { subject: string; body: string } {
  const f = first(c.creatorName);
  const fee = c.fee !== undefined ? inr(c.fee) : '';
  const subject = t === 'invite' ? INVITE_SUBJECT(c.code, c.product) : REPLY_SUBJECT(c.code, c.product);
  let body: string;
  switch (t) {
    case 'invite':
      body = `Hi ${f},\n\nWe'd love to work with you on ${c.product}. Here is what we have in mind:\n\nProduct: ${c.product}\nDeliverables: ${c.deliverables}\nPosting deadline: ${c.deadline}\nFee: ${fee}\n\nIf this works for you, just reply "yes". If you'd like to suggest a different fee, please tell us the amount.${SIGN}`;
      break;
    case 'confirmation':
      body = `Hi ${f},\n\nWonderful, we're delighted to confirm your collaboration on ${c.product} at ${fee}. Our team will share next steps shortly.${SIGN}`;
      break;
    case 'agreement':
      body = `Hi ${f},\n\nThanks for coming back to us. We're happy to agree to ${fee} for ${c.product}. Could you reply "yes" to confirm?${SIGN}`;
      break;
    case 'counter':
      body = `Hi ${f},\n\nThanks for your reply. The most we can offer for this campaign is ${fee}. Would that work for you? Just reply "yes" to confirm.${SIGN}`;
      break;
    case 'polite_no':
      body = `Hi ${f},\n\nThank you for considering us. Unfortunately we can't go beyond our approved budget for this campaign, so we won't be able to take this forward this time. We'd love to work with you in the future.${SIGN}`;
      break;
    case 'clarify':
      body = `Hi ${f},\n\nThanks for your reply. I want to make sure I've understood: are you happy to go ahead at ${fee}, or would you like to suggest a different fee? A quick "yes", "no" or an amount is all we need.${SIGN}`;
      break;
    case 'clarify_close':
      body = `Hi ${f},\n\nThanks for getting back to us. As we haven't been able to confirm the details, we'll close this invitation for now. Please do reach out if anything changes.${SIGN}`;
      break;
    case 'holding':
      body = `Hi ${f},\n\nThanks for your message. I've passed this to the team, who will come back to you.${SIGN}`;
      break;
    case 'thanks':
      body = `Hi ${f},\n\nThanks for letting us know. We completely understand and hope to work together another time.${SIGN}`;
      break;
    case 'reminder':
      body = `Hi ${f},\n\nA quick nudge on our invitation to collaborate on ${c.product} at ${fee}. If it works for you, just reply "yes", or tell us if you'd prefer a different fee.${SIGN}`;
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
