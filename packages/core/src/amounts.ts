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
const RIVAL_BEFORE = /(offers?|offered|offering|paying|pays|paid|quoted|quote from|other brand|another brand|competitor|they pay|rival)[^.?!\n]{0,40}$/i;
const UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, thou: 1e3, hazaar: 1e3, hazar: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5 };

const RE = /(?:(₹|rs\.?|inr|rupees?)\s*)?(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|thousand|thou|hazaar|hazar|lakhs?|lacs?|l)?(?![a-z0-9])/gi;

export function extractAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  let m: RegExpExecArray | null;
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
  return out;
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
