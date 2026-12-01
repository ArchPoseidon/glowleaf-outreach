// Comprehensive live test against the DEPLOYED app: real Vercel + Neon + Gmail + Gemini.
//   tsx --env-file=.env scripts/run-hosted.mts <baseUrl> <accessKeyFile> <creatorInbox> <managerInbox>
// Creators are "+" aliases of <creatorInbox>, so all their mail lands in one real inbox. Each simulated creator reply is sent from the app's
// Gmail account to itself (threaded to our last email) and BCC'd to that creator's alias, so the creator inbox shows both sides.
import fs from 'node:fs';
import nodemailer from 'nodemailer';
import { SCENARIOS, type Scenario } from './mock-scenarios.js';
import { buildSheetFrom } from './mock-sheets-lib.js';

const [BASE, KEYFILE, CREATOR, MANAGER] = process.argv.slice(2);
const CODES = (process.env.CODES ?? 'INV-101,INV-102,INV-103,INV-104,INV-105,INV-107,INV-109,INV-110,INV-201,INV-204,INV-301,INV-305,INV-306').split(',');
const CAMPAIGN = process.env.CAMPAIGN ?? 'Glow Serum Launch';
const USER = process.env.GMAIL_USER!, PASS = process.env.GMAIL_APP_PASSWORD!;
const [cl, cd] = CREATOR.split('@');
const alias = (code: string) => `${cl}+${code.toLowerCase().replace('-', '')}@${cd}`;
const t0 = Date.now();
const log = (m: string) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- owner session ----
const u = await fetch(`${BASE}/api/unlock?key=${encodeURIComponent(fs.existsSync(KEYFILE) ? fs.readFileSync(KEYFILE, 'utf8').trim() : '')}`);
if (!u.ok) throw new Error('unlock failed ' + u.status);
const cookie = (u.headers.get('set-cookie') ?? '').split(';')[0];
const call = async (method: string, path: string, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}) => {
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(BASE + path, { method, headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
      const text = await r.text();
      return { status: r.status, body: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null };
    } catch (e) { if (a === 2) throw e; await sleep(1500); }
  }
  throw new Error('unreachable');
};
const settings = (await call('GET', '/api/settings')).body;
log(`deployed app: email ${settings.emailMode}, classifier ${settings.classifier}, clock ${settings.clockMode}`);
if (settings.emailMode !== 'gmail' || !settings.gmailConfigured) throw new Error('deployed app is not in live Gmail mode');

// ---- upload + launch ----
const picks = CODES.map((c) => SCENARIOS.find((s) => s.code === c)!).filter(Boolean);
const sheet = await buildSheetFrom(picks, CAMPAIGN, alias, MANAGER);
fs.mkdirSync('fixtures/mock', { recursive: true }); fs.writeFileSync('fixtures/mock/Glowleaf_Live_Test.xlsx', sheet);
const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(sheet)]), 'Glowleaf_Live_Test.xlsx');
const up = await call('POST', '/api/campaigns/upload?mode=live', undefined, fd);
if (up.status !== 200 || !up.body.valid) throw new Error('upload failed ' + JSON.stringify(up.body).slice(0, 400));
const cid = up.body.campaignId as string;
log(`uploaded "${CAMPAIGN}" (${up.body.preview.invitations.length} creators) to the deployed app`);
const chk = (await call('GET', `/api/campaigns/${cid}/launch-check`)).body;
log(`launch check: ${chk.invitations} creators, sender ${chk.sender}, overlaps ${chk.overlaps.length}`);
const l = await call('POST', `/api/campaigns/${cid}/launch`);
if (l.status !== 200) throw new Error('launch failed ' + JSON.stringify(l.body));
log('launched: real invitations are going out');

// ---- drive the deployed worker loop (Vercel has no always-on worker) ----
let stop = false;
if (!process.env.NO_TICK) (async () => { while (!stop) { try { await call('POST', '/api/tick'); } catch { /* retry next round */ } await sleep(3000); } })();
else log('NO_TICK: no dashboard and no tick calls; the app must move on its own when the campaign is read');
const state = async () => (await call('GET', `/api/campaigns/${cid}/state`)).body;
const invOf = async (code: string) => (await state()).invitations.find((i: any) => i.code === code);
for (let k = 0; k < 60; k++) { const s = await state(); if (s.invitations.every((i: any) => i.emails.some((e: any) => e.kind === 'invite' && e.status === 'SENT'))) break; await sleep(2000); }
log('all invitations SENT; waiting 10s for delivery');
await sleep(10_000);

const smtp = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 3, auth: { user: USER, pass: PASS } });
const turns: { code: string; ms: number }[] = [];
async function say(s: Scenario, text: string) {
  const inv = await invOf(s.code);
  const outs = inv.emails.filter((e: any) => e.direction === 'OUT' && e.status === 'SENT');
  const last = outs[outs.length - 1];
  const inBefore = inv.emails.filter((e: any) => e.direction === 'IN').length;
  const outBefore = outs.length;
  const sent = Date.now();
  await smtp.sendMail({ from: `${s.name} <${USER}>`, to: USER, bcc: alias(s.code), subject: `Re: ${last.subject.replace(/^(\[INV-\d+\]) Re: /, '$1 ')}`, text, inReplyTo: last.messageId, references: outs.map((o: any) => o.messageId) });
  log(`${s.code} ${s.name.split(' ')[0]}: "${text.slice(0, 70)}"`);
  for (let k = 0; k < 75; k++) {
    await sleep(2000);
    const now = await invOf(s.code);
    const ins = now.emails.filter((e: any) => e.direction === 'IN').length;
    const outsNow = now.emails.filter((e: any) => e.direction === 'OUT' && e.status === 'SENT').length;
    const pending = now.emails.some((e: any) => e.direction === 'OUT' && (e.status === 'QUEUED' || e.status === 'SENDING'));
    if (ins > inBefore && !pending && (outsNow > outBefore || ['ESCALATED', 'DECLINED'].includes(now.status) || k > 20)) { if (outsNow > outBefore) turns.push({ code: s.code, ms: Date.now() - sent }); return; }
  }
  log(`${s.code}: no reaction within 150s`);
}
await Promise.all(picks.map(async (s) => { for (const t of s.steps) await say(s, t); }));
log('all conversations played; waiting for the reminder, no-response and the single summary...');
for (let k = 0; k < 170; k++) { const r = (await call('GET', `/api/campaigns/${cid}/summary`)).body; if (r?.ready) break; await sleep(5000); }
stop = true;

// ---- evaluate ----
const final = await state();
const rows = picks.map((s) => {
  const inv = final.invitations.find((i: any) => i.code === s.code);
  const outs = inv.emails.filter((e: any) => e.direction === 'OUT');
  const problems: string[] = [];
  if (!s.expect.status.includes(inv.status)) problems.push(`status ${inv.status}, expected ${s.expect.status.join('/')}`);
  if (s.expect.fee !== undefined && inv.agreedFee !== s.expect.fee) problems.push(`fee ${inv.agreedFee}, expected ${s.expect.fee}`);
  const figs = outs.filter((e: any) => e.kind !== 'escalation').flatMap((e: any) => [...(e.body + ' ' + e.subject).matchAll(/₹\s?([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, ''))));
  if (figs.some((n: number) => n > s.max)) problems.push(`R6: a figure above max ${s.max}`);
  if (outs.some((e: any) => e.status === 'BLOCKED')) problems.push('blocked email');
  const esc = outs.filter((e: any) => e.kind === 'escalation');
  if (s.expect.escalation && esc.length !== 1) problems.push(`escalations ${esc.length}`);
  return { s, inv, ok: problems.length === 0, problems };
});
const summ = (await call('GET', `/api/campaigns/${cid}/summary`)).body;
for (const r of rows) log(`${r.ok ? 'PASS' : 'FAIL'} ${r.s.code} ${r.s.title}: ${r.inv.status}${r.inv.agreedFee ? ' @' + r.inv.agreedFee : ''}${r.problems.length ? '  <-- ' + r.problems.join('; ') : ''}`);
const lat = turns.map((t) => t.ms).sort((a, b) => a - b);
log(`reply time (creator email sent -> our reply sent, through Vercel + Gmail): median ${(lat[Math.floor(lat.length / 2)] / 1000).toFixed(1)}s, slowest ${(lat[lat.length - 1] / 1000).toFixed(1)}s, ${lat.length} replies`);
log(`summary ${summ?.ready ? 'sent to ' + MANAGER : 'NOT sent'}:\n${summ?.text ?? ''}`);

let md = `# Live run on the deployed app (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)\n\nReal Vercel + Neon + Gmail + Gemini. Creators: \`${cl}+inv###@${cd}\`. Manager: \`${MANAGER}\`. ${rows.filter((r) => r.ok).length}/${rows.length} scenarios passed. Median reply time ${(lat[Math.floor(lat.length / 2)] / 1000).toFixed(1)} s.\n\n`;
for (const r of rows) {
  md += `## ${r.s.code} ${r.s.name}: ${r.s.title}\nBudget: standard ₹${r.s.std.toLocaleString('en-IN')}, maximum ₹${r.s.max.toLocaleString('en-IN')}. **Result: ${r.inv.status}${r.inv.agreedFee ? ' at ₹' + r.inv.agreedFee.toLocaleString('en-IN') : ''}** ${r.ok ? '(pass)' : '(FAIL: ' + r.problems.join('; ') + ')'}\n\n`;
  for (const e of r.inv.emails) md += `**${e.direction === 'IN' ? 'Creator' : e.kind === 'escalation' ? 'Escalation to manager' : 'Glowleaf (' + e.kind + ')'}** · ${e.subject}\n\n> ${e.body.trim().split('\n').join('\n> ')}\n\n`;
}
md += `## Summary emailed to the manager\n\n\`\`\`\n${summ?.text ?? '(not sent)'}\n\`\`\`\n`;
fs.writeFileSync(process.env.OUT_MD ?? 'docs/live-run-hosted.md', md);
smtp.close();
console.log(`\nhosted live run: ${rows.filter((r) => r.ok).length}/${rows.length} passed`);
process.exit(rows.every((r) => r.ok) ? 0 : 1);
