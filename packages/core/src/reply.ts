// Strip quoted history and signatures so only the creator's new words are read.
export function cleanReply(raw: string): string {
  const text = raw.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.trim();
    if (/^on .{5,200}wrote:?$/i.test(t) || (/^on .{5,200}$/i.test(t) && /wrote:?$/i.test((lines[i + 1] ?? '').trim()))) break;
    if (/^-{2,}\s*(original message|forwarded message)/i.test(t) || /^_{5,}$/.test(t)) break;
    if (/^(from|sent|to|subject):\s/i.test(t) && /^(from|sent):/i.test(t)) break;
    if (/^-- ?$/.test(l) || /^--\s*$/.test(t)) break;
    if (/^sent from my (iphone|ipad|android|mobile|phone)/i.test(t) || /^get outlook for/i.test(t)) break;
    if (t.startsWith('>')) continue;
    out.push(l);
  }
  return out.join('\n').trim();
}

const AUTO_RE = /(out of (the )?office|automatic reply|auto[- ]?reply|autoreply|away from (my )?(desk|email)|on (annual )?leave until|i am currently out|will be back on|vacation reply)/i;
export function looksAutoReply(subject: string, body: string, headers: Record<string, string> = {}): boolean {
  const h = (k: string) => (headers[k] ?? headers[k.toLowerCase()] ?? '').toLowerCase();
  if (h('auto-submitted') && h('auto-submitted') !== 'no') return true;
  if (h('x-autoreply') || h('x-autorespond') || /auto_reply|auto-reply|bulk|junk/.test(h('precedence'))) return true;
  return AUTO_RE.test(subject) || AUTO_RE.test(body.slice(0, 400));
}
