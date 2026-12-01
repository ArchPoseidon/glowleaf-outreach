import { allAmountValues, askedFee } from './amounts.js';
import { cleanReply, looksAutoReply } from './reply.js';
import type { InviteEvent, InviteState } from './stateMachine.js';

export type Intent = 'accept' | 'decline' | 'propose_fee' | 'opt_out' | 'question' | 'unclear';
export interface Classification {
  intent: Intent;
  fee_inr: number | null;
  commits_to_fee: boolean;
  out_of_brief_terms: string[]; // exclusivity | ad_usage_rights | other
  term_notes: string;
  is_auto_reply: boolean;
  confidence: number;
}
export interface ClassifierInput {
  cleanedBody: string;
  lastEmail: string;
  offeredFee: number;
  brief: string;
}
export interface ReplyClassifier {
  name: string;
  classify(input: ClassifierInput): Promise<unknown>;
}

const INTENTS: Intent[] = ['accept', 'decline', 'propose_fee', 'opt_out', 'question', 'unclear'];

/** Schema check. Returns a clean Classification or null if invalid. */
export function validateClassification(raw: unknown): Classification | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!INTENTS.includes(r.intent as Intent)) return null;
  if (typeof r.confidence !== 'number' || r.confidence < 0 || r.confidence > 1) return null;
  if (typeof r.commits_to_fee !== 'boolean' || typeof r.is_auto_reply !== 'boolean') return null;
  if (r.fee_inr !== null && r.fee_inr !== undefined && (typeof r.fee_inr !== 'number' || !Number.isFinite(r.fee_inr))) return null;
  if (!Array.isArray(r.out_of_brief_terms) || !r.out_of_brief_terms.every((t) => typeof t === 'string')) return null;
  return {
    intent: r.intent as Intent,
    fee_inr: (r.fee_inr as number | null | undefined) ?? null,
    commits_to_fee: r.commits_to_fee as boolean,
    out_of_brief_terms: r.out_of_brief_terms as string[],
    term_notes: typeof r.term_notes === 'string' ? r.term_notes : '',
    is_auto_reply: r.is_auto_reply as boolean,
    confidence: r.confidence as number,
  };
}

export const MIN_CONFIDENCE = 0.7;

/** Guardrails applied to every adapter's output. Returns null = treat as unclear. */
export function guard(raw: unknown, cleanedBody: string): { c: Classification | null; note: string } {
  const c = validateClassification(raw);
  if (!c) return { c: null, note: 'invalid classifier output -> unclear' };
  if (c.confidence < MIN_CONFIDENCE) return { c: null, note: `confidence ${c.confidence} < ${MIN_CONFIDENCE} -> unclear` };
  // A rejected fee is never used. But if the model also found an out-of-brief term, the message still goes to the manager as a question:
  // escalating is the safe outcome, and no fee is agreed either way (R11).
  const keepTerms = (why: string): { c: Classification | null; note: string } =>
    c.out_of_brief_terms.length && c.intent !== 'opt_out' && c.intent !== 'decline'
      ? { c: { ...c, intent: 'question', fee_inr: null, commits_to_fee: false }, note: `${why}; fee dropped, out-of-brief term kept` }
      : { c: null, note: `${why} -> unclear` };
  if (c.fee_inr !== null) {
    const present = allAmountValues(cleanedBody);
    if (!present.includes(c.fee_inr)) return keepTerms(`fee_inr ${c.fee_inr} not found in the message text`);
  }
  if (c.intent === 'propose_fee' && c.fee_inr === null) return keepTerms('propose_fee without a fee');
  return { c, note: 'ok' };
}

// ---- Which out-of-brief terms does the brief already cover? (R9) ----
const BRIEF_COVERS: Record<string, RegExp> = {
  exclusivity: /exclusiv/i,
  ad_usage_rights: /(usage rights|paid ads?|ad usage|ads? rights|re-?use|whitelist|repurpos|ad creative|run (it|them) as ads?)/i,
};
export function termsOutsideBrief(terms: string[], brief: string): string[] {
  return terms.filter((t) => {
    const cover = BRIEF_COVERS[t];
    return !(cover && cover.test(brief));
  });
}

/** Turn structured facts into a lifecycle event. Pure; the only place intent becomes a decision. */
export function decide(s: InviteState, c: Classification | null, opts: { isAuto: boolean; brief: string }): { event: InviteEvent; note: string } {
  if (opts.isAuto || c?.is_auto_reply) return { event: { type: 'AUTO_REPLY' }, note: 'auto-reply: not a reply (R16)' };
  if (!c) return { event: { type: 'UNCLEAR' }, note: 'unclear' };
  if (c.intent === 'opt_out') return { event: { type: 'OPT_OUT' }, note: 'opt-out (R14)' };
  const outside = termsOutsideBrief(c.out_of_brief_terms, opts.brief);
  if (outside.length && c.intent !== 'decline') {
    return { event: { type: 'OUT_OF_BRIEF', terms: outside, notes: c.term_notes }, note: `out-of-brief term(s): ${outside.join(', ')} (R8/R10/R11)` };
  }
  switch (c.intent) {
    case 'decline': return { event: { type: 'NO' }, note: 'clear no (R15)' };
    case 'accept':
      if (c.fee_inr !== null && c.fee_inr !== s.currentOffer) return { event: { type: 'ASK_FEE', amount: c.fee_inr, commits: true }, note: `accept with fee ${c.fee_inr}` };
      return { event: { type: 'YES' }, note: `clear yes to ${s.currentOffer} (R2)` };
    case 'propose_fee':
      return { event: { type: 'ASK_FEE', amount: c.fee_inr as number, commits: c.commits_to_fee }, note: `fee ${c.fee_inr}, commits=${c.commits_to_fee}` };
    default:
      return { event: { type: 'UNCLEAR' }, note: `${c.intent} -> unclear (R12)` };
  }
}

/** The whole read-a-reply step, shared by the live pipeline and the test runner so tests exercise production logic. */
export async function interpretReply(p: { rawBody: string; subject: string; headers?: Record<string, string>; state: InviteState; brief: string; lastEmail: string; classifier: ReplyClassifier }) {
  let cleaned = cleanReply(p.rawBody);
  if (cleaned.length > 6000) cleaned = cleaned.slice(0, 6000); // a huge reply is read by its first 6,000 characters
  // An empty reply (nothing but quoted text or a signature) is not a reply: it is stored and ignored, like an auto-reply.
  const isAuto = cleaned.trim().length === 0 || looksAutoReply(p.subject, cleaned, p.headers ?? {});
  const input: ClassifierInput = { cleanedBody: cleaned, lastEmail: p.lastEmail, offeredFee: p.state.currentOffer, brief: p.brief };
  let output: unknown = null;
  let error: string | null = null;
  let cls: Classification | null = null;
  let guardNote = 'auto-reply: classifier skipped';
  if (!isAuto) {
    try { output = await p.classifier.classify(input); const g = guard(output, cleaned); cls = g.c; guardNote = g.note; }
    catch (e) { error = (e as Error).message; guardNote = `classifier error -> unclear: ${error}`; }
  }
  // Safety nets behind the model (all can only make the bot more cautious, never agree a fee):
  if (!isAuto) {
    const dt = detectTerms(cleaned);
    if (cls && cls.intent !== 'opt_out' && cls.intent !== 'decline') {
      const extra = dt.terms.filter((t) => !cls!.out_of_brief_terms.includes(t));
      if (extra.length) { cls = { ...cls, out_of_brief_terms: [...cls.out_of_brief_terms, ...extra], term_notes: [cls.term_notes, ...dt.notes].filter(Boolean).join(' | ') }; guardNote += `; keyword check added term(s): ${extra.join(', ')}`; }
    } else if (!cls && dt.terms.length) {
      cls = { intent: 'question', fee_inr: null, commits_to_fee: false, out_of_brief_terms: dt.terms, term_notes: dt.notes.join(' | '), is_auto_reply: false, confidence: 1 };
      guardNote += '; keyword check found out-of-brief term(s), escalating';
    }
    if (cls && cls.intent === 'decline' && isPriceObjectionOnly(cleaned)) {
      cls = { ...cls, intent: 'unclear', confidence: Math.max(cls.confidence, MIN_CONFIDENCE) };
      guardNote += '; price objection without a refusal -> unclear (ask for their number), not a decline';
    }
    if (looksLegalThreat(cleaned) && (!cls || ['decline', 'question', 'unclear'].includes(cls.intent))) {
      cls = { intent: 'opt_out', fee_inr: null, commits_to_fee: false, out_of_brief_terms: [], term_notes: 'legal threat or harassment complaint: treated as do-not-contact', is_auto_reply: false, confidence: 1 };
      guardNote += '; legal threat -> opt-out (no further contact)';
    }
  }
  const decision = decide(p.state, cls, { isAuto, brief: p.brief });
  return { cleaned, isAuto, input, output, error, guardNote, cls, decision };
}

// ---- Deterministic term spotting: a safety net behind the model, and the whole detector in the stub ----
const EXCL = /exclusiv/i;
const ADS = /(paid ads?|ads? (usage|rights|use)\b|ad usage|usage rights?|(content|media|image|video) rights|re-?use|re-?purpos|whitelist|spark ads?|dark post|boost(ing)? (the |my )?(post|reel|video)|paid (campaigns?|promotion|partnership|media)|organic (only )?(or|and) paid|paid also|(run|use) (it|them|my|the|this)[^.?!]{0,30}(as |in |for )(your )?(an? )?ads?\b|advertis\w+)/i;
const OTHER = /(extend the deadline|new deadline|different deadline|move the deadline|push the deadline|deadline (be |is )?(moved|extended|changed)|payment terms?|net[- ]?\d+|advance( payment)?|upfront|\d+% (in )?advance|payment in \d+ days|(\+|plus)\s*gst|gst (extra|additional|applicable|invoice|certificate)|\btds\b|extra (reel|stor(y|ies)|post|deliverable)s?|additional (reel|stor(y|ies)|post|deliverable)s?|more (reels|stories|posts)|(only|just) \d+ (reel|stor(y|ies)|post)s?|instead of (a |the |\d+ )?(reel|stor(y|ies)|post|money|the (serum|product))|different product|another product|promote your \w+ instead|(free|extra|additional|more) products? (instead|in addition|on top|as well|too)|product worth|barter|hamper|gifting|affiliate|commission|(send|need|want|get) (me )?(a |the )?(contract|nda|agreement)|contract (before|first)|\bnda\b|company registration|registration certificate|meet (in person|first)|in-person meeting|meeting first)/i;
const NEGATED = /(\bno|\bnot|without|n't|\bzero|\bnon|free of|don'?t need|don'?t want|don'?t require)[-\s]+(\w+\s+){0,2}$/i;
// A complaint about the fee is a negotiating move, not a refusal: it must never close the invitation on its own.
const PRICE_OBJECTION = /(too low|bit low|quite low|very low|low for|lowball|under ?paid|not enough|less for|too little|isn'?t enough|doesn'?t cover|below my (rate|usual|fee)|can you do (better|more)|feels? low)/i;
const REAL_REFUSAL = /(not interested|no,? thanks|no thank|(i'?ll|i will|have to|going to|gonna) pass|\bpass\b|declin|not for me|can'?t do|cannot do|won'?t do|not available|not able|not doing|count me out|i'?m out\b|not this time|no\.?$|^\s*no\b|unsubscribe|stop emailing)/i;
export const isPriceObjectionOnly = (text: string) => PRICE_OBJECTION.test(text) && !REAL_REFUSAL.test(text);
const LEGAL = /(legal (action|notice|proceedings)|\blawyer|\badvocate\b|sue you|consumer court|cyber ?crime|harass(ment|ing)?|\basci\b|(this is|reported as|report(ing)? (you )?(as|for)) spam|report(ing)? (you|this) to)/i;

function matchAt(re: RegExp, t: string): RegExpExecArray | null {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = g.exec(t))) { if (!NEGATED.test(t.slice(Math.max(0, m.index - 40), m.index))) return m; if (m[0].length === 0) g.lastIndex++; }
  return null;
}
/** Which out-of-brief terms the words themselves point to (ignoring negations such as "no exclusivity needed"). */
export function detectTerms(text: string): { terms: string[]; notes: string[] } {
  const terms: string[] = [], notes: string[] = [];
  for (const [name, re] of [['exclusivity', EXCL], ['ad_usage_rights', ADS], ['other', OTHER]] as [string, RegExp][]) {
    const m = matchAt(re, text);
    if (m) { terms.push(name); notes.push(sentenceWith(text, re)); }
  }
  return { terms, notes };
}
export const looksLegalThreat = (text: string) => LEGAL.test(text);

// ---------------- Deterministic stub adapter ----------------
const OPT_OUT = /(unsubscribe|remove me|take me off|stop (emailing|mailing|contacting|messaging|writing)|(do ?n'?o?t|never|no more|please don'?t|dont)\s+(\w+\s+){0,3}(email|e-mail|mail|contact|message|write to|reach out)|leave me alone)/i;
const STRONG_DECLINE = /(not interested|no,? thanks?|no thank|will pass|have to pass|i('ll| will)? pass|decline|not for me|not available|not able|won'?t be able)/i;
const WEAK_DECLINE = /(can'?t|cannot|unable|won'?t)\b/i;
const BARE_NO = /^\s*(no|nope|nah)[\s.,!]*$/i;
const ACCEPT = /(^|\W)(yes|yep|yeah|yup|(?<!not )(?<!n't )sure|sounds good|happy to|deal|agreed|i'?m in|confirmed?|count me in|works for me|let'?s do it|okay|ok|chalega|theek hai|haan|accept(ed)?)(\W|$)/i;
const NON_COMMIT = /(\?|can you|could you|would you|will you|can we|how about|what about|any chance|my rate|i charge|i usually|i normally|my fee|my price|my quote|expect|looking for|require|need|want|ask|rate is|rate for|prefer|hoping|bit more|a little more|raise|bump|stretch|if you can|possible)/i;
const COMMIT = /(happy to|i can do|i'?ll do|i will do|\bdeal\b|agreed|works for me|confirmed|chalega|theek hai|\bok(ay)?\b|sounds good|let'?s do|i'?m in|i accept|accept)/i;

function sentenceWith(text: string, re: RegExp): string {
  const s = text.split(/(?<=[.!?\n])\s+/).find((x) => re.test(x));
  return (s ?? text).trim().slice(0, 200);
}

export const stubClassifier: ReplyClassifier = {
  name: 'stub',
  async classify({ cleanedBody }: ClassifierInput) {
    const t = cleanedBody;
    const terms: string[] = [];
    const notes: string[] = [];
    const dt = detectTerms(t);
    terms.push(...dt.terms); notes.push(...dt.notes);
    const fee = askedFee(t);
    const base = { fee_inr: null as number | null, commits_to_fee: false, out_of_brief_terms: terms, term_notes: notes.join(' | '), is_auto_reply: false, confidence: 0.9 };
    if (OPT_OUT.test(t)) return { ...base, intent: 'opt_out' };
    if (STRONG_DECLINE.test(t) || BARE_NO.test(t)) return { ...base, intent: 'decline' };
    if (fee !== null) {
      const commits = COMMIT.test(t) && !NON_COMMIT.test(t);
      return { ...base, intent: 'propose_fee', fee_inr: fee, commits_to_fee: commits };
    }
    if (WEAK_DECLINE.test(t) && !ACCEPT.test(t)) return { ...base, intent: 'decline' };
    if (ACCEPT.test(t)) return { ...base, intent: 'accept' };
    if (terms.length) return { ...base, intent: 'question' };
    if (/\?/.test(t) || /tell me more|more details/i.test(t)) return { ...base, intent: 'question', confidence: 0.8 };
    return { ...base, intent: 'unclear', confidence: 0.4 };
  },
};
