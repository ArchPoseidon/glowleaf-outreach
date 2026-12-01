// Reads rupee amounts in common forms: 15000, 15,000, 1,50,000, ₹15k, 15 thousand, 1.5L, "15k chalega".
export interface Amount {
  value: number;
  raw: string;
  index: number;
  marked: boolean; // had a currency marker or a unit
  context: 'ask' | 'audience' | 'rival';
}

const MONTHS = /^\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
const AUDIENCE_AFTER = /^\s*(followers?|subs?\b|subscribers?|views?|likes?|reach|people|fans|impressions|audience|engagement)/i;
const AUDIENCE_BEFORE = /(audience of|followers?:?|reach of|reach|have|with)\s*$/i;
// A rival's offer ends at a pivot word: "Rival offered 20000 but do 14000" asks for 14000.
const RIVAL_BEFORE = /(offers?|offered|offering|paying|pays|paid|quoted|quote from|other brand|another brand|competitor|they pay|rival)(?:(?!\b(?:but|however|though|yet|while|whereas|so|can you|could you|would you|will you|do|i)\b)[^.?!\n]){0,40}$/i;
const UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, thou: 1e3, hazaar: 1e3, hazar: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5 };

const RE = /(?:(₹|rs\.?|inr|rupees?)\s*)?(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|thousand|thou|hazaar|hazar|lakhs?|lacs?|l)?(?![a-z0-9])/gi;

// ---- Amounts written in words: "fourteen thousand", "twenty five thousand", "one and a half lakh", "two lakh fifty thousand" ----
const W_SMALL: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const W_TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const W_MULT: Record<string, number> = { thousand: 1e3, hazaar: 1e3, hazar: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5 };
const isNumWord = (w: string) => w in W_SMALL || w in W_TENS || w in W_MULT || w === 'hundred' || w === 'and' || w === 'a' || w === 'half';

/** Finds number-word amounts and returns them with their position in the text. Needs a thousand/lakh word, so "one" or "two" alone never count. */
export function extractWordAmounts(text: string): { value: number; raw: string; index: number }[] {
  const out: { value: number; raw: string; index: number }[] = [];
  const re = /[A-Za-z]+/g;
  const toks: { w: string; i: number; e: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) toks.push({ w: m[0].toLowerCase(), i: m.index, e: m.index + m[0].length });
  for (let a = 0; a < toks.length; a++) {
    if (!(toks[a].w in W_SMALL) && !(toks[a].w in W_TENS) && toks[a].w !== 'a') continue;
    let b = a;
    while (b + 1 < toks.length && isNumWord(toks[b + 1].w) && /^[\s-]+$/.test(text.slice(toks[b].e, toks[b + 1].i))) b++;
    const run = toks.slice(a, b + 1).map((t) => t.w);
    // trim trailing connectors
    while (run.length && ['and', 'a'].includes(run[run.length - 1])) run.pop();
    if (!run.some((w) => w in W_MULT)) { a = b; continue; }
    let total = 0, cur = 0;
    for (let k = 0; k < run.length; k++) {
      const w = run[k];
      if (w in W_SMALL) cur += W_SMALL[w];
      else if (w in W_TENS) cur += W_TENS[w];
      else if (w === 'half') cur += 0.5;
      else if (w === 'hundred') cur = (cur || 1) * 100;
      else if (w in W_MULT) { total += (cur || 1) * W_MULT[w]; cur = 0; }
    }
    total += cur;
    const last = toks[a + run.length - 1];
    if (total >= 1000 && Number.isFinite(total)) out.push({ value: Math.round(total), raw: text.slice(toks[a].i, last.e), index: toks[a].i });
    a = b;
  }
  return out;
}

export function extractAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  let m: RegExpExecArray | null;
  for (const w of extractWordAmounts(text)) {
    const end = w.index + w.raw.length, after = text.slice(end), before = text.slice(Math.max(0, w.index - 60), w.index);
    let context: Amount['context'] = 'ask';
    if (AUDIENCE_AFTER.test(after) || AUDIENCE_BEFORE.test(before)) context = 'audience';
    else if (RIVAL_BEFORE.test(before) || /^\s*(from|by)\s+(another|other|a rival|their)/i.test(after)) context = 'rival';
    out.push({ value: w.value, raw: w.raw, index: w.index, marked: true, context });
  }
  RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    const marker = m[1];
    const num = parseFloat(m[2].replace(/,/g, ''));
    const unit = m[3]?.toLowerCase();
    const value = Math.round(num * (unit ? UNITS[unit] : 1));
    const end = m.index + m[0].length;
    const after = text.slice(end);
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    const marked = !!marker || !!unit;
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!marked) {
      if (value < 1000 || value > 10_000_000) continue; // small counts, phone numbers
      if (value >= 1900 && value <= 2100 && !m[2].includes(',')) continue; // years
    }
    if (marked && !marker && value < 1000) continue; // "5 l" noise
    if (MONTHS.test(after) && !marked) continue;
    let context: Amount['context'] = 'ask';
    if (AUDIENCE_AFTER.test(after) || (AUDIENCE_BEFORE.test(before) && !marker)) context = 'audience';
    else if (RIVAL_BEFORE.test(before) || /^\s*(from|by)\s+(another|other|a rival|their)/i.test(after)) context = 'rival';
    out.push({ value, raw: m[0].trim(), index: m.index, marked, context });
  }
  return out.sort((x, y) => x.index - y.index);
}

/** The fee the creator is asking for: last amount that is not an audience size or a rival's offer. */
export function askedFee(text: string): number | null {
  const c = extractAmounts(text).filter((a) => a.context === 'ask');
  return c.length ? c[c.length - 1].value : null;
}

export const allAmountValues = (text: string) => extractAmounts(text).map((a) => a.value);

/** Every rupee figure written in an outgoing email body (used by the R6 cap). */
export function rupeeFiguresInBody(body: string): number[] {
  const re = /(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|lakhs?|l)?/gi;
  const out: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const u = m[2]?.toLowerCase();
    out.push(Math.round(parseFloat(m[1].replace(/,/g, '')) * (u ? (u === 'k' ? 1e3 : 1e5) : 1)));
  }
  return out;
}

export const fmtINR = (n: number) => n.toLocaleString('en-IN');
