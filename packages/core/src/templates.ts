// Every email containing a fee is built here; the number is inserted by code, never by a model.
// Voice: a warm, real person on the Glowleaf partnerships team. Each reply opens with one or two sentences that answer what the creator
// actually said. Those openings may be written by the language model (see server/composer.ts) but are validated to contain no figures, no
// promises and no agreement; if the model is unavailable or fails validation, a hand-written variant is used. Everything after the opening is a template.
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
  opening?: string; // a validated opening line written for this reply; replaces the stock variant
}
const SIGN = '\n\nWarm regards,\nGlowleaf Partnerships';
const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
const inr = (n: number) => `₹${fmtINR(n)}`;
const hash = (s: string) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const pick = <T,>(xs: T[], seed: string): T => xs[hash(seed) % xs.length];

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

/** Hand-written openings, used whenever a model-written one is not available. None contains a figure or a promise. */
export const STOCK_OPENINGS: Record<string, string[]> = {
  agreement: [
    "Thanks for coming back to us so quickly. I think we can make that work, and I'm glad we've found a number that suits both sides.",
    "I appreciate you telling us what you have in mind. That's something we can work with.",
    "Thank you for being open about what you have in mind. I'm happy to meet you there.",
  ],
  counter: [
    "Thank you for being so upfront with me, I really appreciate it. I took your note back to the team to see how far we could go.",
    "I appreciate you telling us exactly where you stand. I checked with the team on whether there was any room.",
    "Thanks for being so open with me. I went back to the team with your note, and I'd like to be just as open with you.",
  ],
  confirmation: [
    "Wonderful, it's official! We're so happy to have you on this campaign.",
    "That's brilliant news. Welcome aboard, we're really glad you said yes.",
    "Lovely, that's settled. We're delighted to be working with you.",
  ],
  polite_no: [
    "Thank you for being so clear about what you need, and for the time you've put into this conversation.",
    "I appreciate your honesty, and the care you've clearly put into thinking this through.",
    "Thank you for coming back to us and for being so direct. It really does help.",
  ],
  clarify: [
    "Thanks for getting back to me. I want to be sure I've understood you properly before we go any further.",
    "Thank you for your reply. I'd rather check than guess, so let me make sure I've got this right.",
    "Appreciate you writing back. I'm not completely sure I've read your message correctly, so a quick check from my side.",
  ],
  clarify_close: [
    "Thank you for getting back to me again. Since we haven't been able to pin down the details, I'm going to close this invitation for now.",
    "I appreciate your patience. As we haven't managed to settle the details, I'll step back and close this invitation for now.",
  ],
  holding: [
    "Thanks for flagging this, it's a fair thing to raise.",
    "Appreciate you being upfront about this, that's useful for us to know.",
    "Thank you for bringing this up. It's a good question and not one I want to answer off the cuff.",
  ],
  thanks: [
    "Thank you for letting us know, and for taking the time to reply. I really appreciate it.",
    "I appreciate you being straightforward with us. That's completely fine.",
    "Thanks so much for getting back to us, even with a no. It means a lot.",
  ],
  reminder: [
    "Just popping back to this in case it got buried in your inbox.",
    "I wanted to follow up on my earlier note, as I know how quickly inboxes fill up.",
    "A quick nudge on our invitation, in case it slipped through.",
  ],
};
const INVITE_INTROS = [
  "Hope your week is going well! I'm writing from the Glowleaf partnerships team in Mumbai. We're putting together {camp} and think your content would be a lovely fit.",
  "Hello from Glowleaf! We're working on {camp} and your style is just what we've been looking for, so I wanted to reach out to you directly.",
  "I'm reaching out from Glowleaf, a skincare brand based in Mumbai. We're planning {camp}, and we'd really love to have you involved.",
];

export function renderCreatorEmail(t: Template, c: TemplateCtx): { subject: string; body: string } {
  const f = first(c.creatorName);
  const fee = c.fee !== undefined ? inr(c.fee) : '';
  const camp = c.campaign ? `our ${c.campaign} campaign` : `our ${c.product} campaign`;
  const subject = t === 'invite' ? INVITE_SUBJECT(c.code, c.product) : REPLY_SUBJECT(c.code, c.product);
  const open = c.opening?.trim() || pick(STOCK_OPENINGS[t] ?? [''], c.code + t);
  let body: string;
  switch (t) {
    case 'invite':
      body = `Hi ${f},\n\n${pick(INVITE_INTROS, c.code).replace('{camp}', camp)}\n\n${offerBlock(c, fee, "Here's what we have in mind")}\n\nIf this sounds good to you, just reply "yes" and I'll lock it in. If you'd like to talk about the fee, or you have any questions about the brief, tell me what you're thinking. I'm happy to talk it through.${SIGN}`;
      break;
    case 'confirmation':
      body = `Hi ${f},\n\n${open}\n\n${offerBlock(c, fee, "Here's what we've confirmed")}\n\nOur team will be in touch shortly with next steps. If you need anything from us in the meantime, just reply to this email.${SIGN}`;
      break;
    case 'agreement':
      body = `Hi ${f},\n\n${open}\n\nWe're happy to go with ${fee} for ${c.deliverables} on ${c.product}. Could you reply with a quick "yes" to confirm? As soon as I have that, it's locked in on our side.${SIGN}`;
      break;
    case 'counter':
      body = `Hi ${f},\n\n${open}\n\nThe most we're able to offer for ${camp} is ${fee}, for ${c.deliverables}. That's the top of what has been approved on our side, so I can't go beyond it, but I'd genuinely love to have you on this one.\n\nWould that work for you? Just reply "yes" and I'll confirm it straight away.${SIGN}`;
      break;
    case 'polite_no':
      body = `Hi ${f},\n\n${open}\n\nI took your note to the team, and I'm sorry to say we can't go beyond the budget we've approved for this campaign, so we won't be able to take this forward this time. It isn't a reflection of your work at all, and we'd really like to find another project to do together.${SIGN}`;
      break;
    case 'clarify':
      body = `Hi ${f},\n\n${open}\n\nSo that we're on the same page, here's what we have on the table:\n\n${offerBlock(c, fee, 'Our offer')}\n\nCould you let me know whether that works for you, or tell me the fee you'd prefer? A quick "yes", "no" or an amount is all I need.${SIGN}`;
      break;
    case 'clarify_close':
      body = `Hi ${f},\n\n${open}\n\nIf anything changes on your side, please do get in touch and we'll be glad to pick this up again.${SIGN}`;
      break;
    case 'holding':
      body = `Hi ${f},\n\n${open}\n\nI've passed this to the team, who will come back to you.${c.terms?.length ? `\n\n(That covers ${topicPhrase(c.terms)}. We haven't agreed anything yet, and nothing changes until the team replies.)` : ''}${SIGN}`;
      break;
    case 'thanks':
      body = `Hi ${f},\n\n${open}\n\nWe completely understand, and we hope we can work together another time. Wishing you a great month ahead.${SIGN}`;
      break;
    case 'reminder':
      body = `Hi ${f},\n\n${open}\n\n${offerBlock(c, fee, "Here's the invitation again")}\n\nIf it works for you, just reply "yes". If you'd like a different fee, or you have any questions, tell me and I'll do my best to help.${SIGN}`;
      break;
  }
  return { subject, body };
}

const ADVICE: Record<string, string> = {
  exclusivity: 'Decide whether you are willing to offer exclusivity, for how long and in which category, and whether that changes the fee. The app has not agreed to anything.',
  ad_usage_rights: 'Decide whether Glowleaf wants to run this content as paid ads, for how long, and what that costs. The app has not agreed to anything.',
  other: 'This is a term the brief does not cover (for example payment terms, a change to the deliverables or the deadline, a contract or a call). Decide how you want to respond.',
};
const TERM_NAMES: Record<string, string> = { exclusivity: 'exclusivity', ad_usage_rights: 'using the content in ads', other: 'another term outside the brief' };

export function renderEscalation(p: { code: string; creatorName: string; creatorEmail: string; campaign: string; product: string; terms: string[]; notes: string; message: string; appUrl: string; inviteId: string }) {
  const f = first(p.creatorName);
  const names = p.terms.map((t) => TERM_NAMES[t] ?? t).join(' and ');
  const advice = [...new Set(p.terms)].map((t) => `• ${ADVICE[t] ?? ADVICE.other}`).join('\n');
  return {
    subject: `ESCALATION [${p.code}]`,
    body: `Hi,

${p.creatorName} just replied on ${p.campaign} (${p.code}) and raised something outside the brief, so I've stopped replying and I'm handing it to you.

What they raised: ${names}${p.notes ? `\nNotes: ${p.notes}` : ''}

Their words:
"${p.message.replace(/\s+/g, ' ').trim().slice(0, 800)}"

Where things stand
• ${f} has received a short holding reply, so they know a person will come back to them.
• Nothing has been agreed and no fee has been confirmed.
• The app will not send any further automatic replies on this invitation. Any reply has to come from you.

What I'd suggest
${advice}

You can reply to ${f} directly at ${p.creatorEmail}. A starting point:

"Hi ${f}, thanks for raising ${names}. [Your decision here.] Let me know if that works for you."

Open the invitation in the dashboard: ${p.appUrl}/invites/${p.inviteId}${SIGN}`,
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

// ---- Opening validation: a model-written opening is only used if it passes every check ----
const NUMBER_WORD = /\b(thousand|lakhs?|lacs?|hundred|crore|rupees?|rs\.?|inr|fee|fees|rate|budget|price|pay|paid|payment|discount|k)\b/i;
const COMMITMENT = /\b(we (agree|accept|confirm|guarantee|promise|will (pay|give|offer|match))|you (have|got) (the|a) (deal|job)|it'?s a deal|deal done|guaranteed|i promise)\b/i;
/** Returns the cleaned opening if it is safe to send, otherwise null. Never allows digits, currency, figures in words, or commitments. */
export function validateOpening(raw: unknown, kind: string): string | null {
  if (typeof raw !== 'string') return null;
  let t = raw.replace(/\s+/g, ' ').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  t = t.replace(/^(hi|hello|hey|dear)\b[^,.!]{0,30}[,!.]\s*/i, '').trim(); // the email adds its own greeting
  if (t) t = t[0].toUpperCase() + t.slice(1);
  if (t.length < 20 || t.length > 320) return null;
  if (/[0-9₹$€£%@<>{}\[\]\\]|https?:|www\./i.test(t)) return null;
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(t)) return null; // no emoji
  if (NUMBER_WORD.test(t)) return null;
  if (COMMITMENT.test(t) && kind !== 'confirmation') return null;
  if ((t.match(/[.!?]/g) ?? []).length > 3) return null;
  if (!/[.!]$/.test(t)) return null; // complete sentences only (also rejects text cut off mid-sentence and questions)
  if (kind === 'holding' && /(approve|agree|yes|no problem|sure thing|definitely|absolutely)/i.test(t)) return null;
  return t;
}
