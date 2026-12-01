// Plays the mock scenarios end to end and checks every guardrail. Live Gemini, throwaway local Postgres.
//   tsx --env-file=.env scripts/run-scenarios.mts sandbox            all three sheets, no email leaves the machine
//   tsx --env-file=.env scripts/run-scenarios.mts gmail [manager]    sheet A over REAL Gmail; creators are +aliases of the app's own inbox,
//                                                                    the manager address (default: the app inbox) receives real escalation/summary mail
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import nodemailer from 'nodemailer';
// @ts-ignore plain JS helper
import { startPg } from './pg-lib.mjs';
import { SCENARIOS, SHEETS, type Scenario } from './mock-scenarios.js';

const MODE = (process.argv[2] ?? 'sandbox') as 'sandbox' | 'gmail';
const ONLY = process.env.CODES ? new Set(process.env.CODES.split(',').map((x) => x.trim())) : undefined; // e.g. CODES=INV-101,INV-301 limits a run (and the emails it sends)
const PICK = SCENARIOS.filter((x) => !ONLY || ONLY.has(x.code));
const SHEETKEYS = (['A', 'B', 'C'] as const).filter((k) => PICK.some((x) => x.sheet === k));
const USER = process.env.GMAIL_USER ?? '', PASS = process.env.GMAIL_APP_PASSWORD ?? '';
const MANAGER = process.argv[3] ?? (MODE === 'gmail' ? USER : 'manager@example.com');
if (MODE === 'gmail' && (!USER || !PASS)) throw new Error('Gmail credentials missing');
const [ul, ud] = (USER || 'x@y').split('@');

const pg = await startPg({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'glowleaf-scn-pg-')), port: 54332 });
process.env.DATABASE_URL = pg.url; process.env.POLL_MS = '3000';
if (MODE === 'sandbox') { process.env.GMAIL_USER = ''; process.env.GMAIL_APP_PASSWORD = ''; process.env.ALLOW_SANDBOX = '1'; }
execSync('npx prisma migrate deploy', { stdio: 'ignore', env: process.env });
const { buildApp } = await import('../apps/api/src/index.js');
const { prisma, setSetting, tick } = await import('../packages/server/src/index.js');
const { rupeeFiguresInBody } = await import('../packages/core/src/index.js');
const { buildSheet } = await import('./mock-sheets-lib.js');
const app = await buildApp();
const api = async (method: 'GET' | 'POST', url: string, payload?: unknown) => { const r = await app.inject({ method, url, payload: payload as any }); return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null }; };
const t0 = Date.now();
const log = (m: string) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- upload + launch ----
const campaigns: Record<string, string> = {};
await setSetting('clockMode', 'demo');
if (MODE === 'gmail') { await setSetting('emailMode', 'gmail'); await setSetting('gmailSince', new Date(Date.now() - 60_000).toISOString()); }
for (const k of SHEETKEYS) {
  const buf = await buildSheet(k, (code) => MODE === 'gmail' ? `${ul}+${k.toLowerCase()}${code.slice(-2)}@${ud}` : `${k.toLowerCase()}${code.slice(-2)}@creators.test`, MANAGER, 28, ONLY);
  const b = '----s' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${SHEETS[k].file}"\r\nContent-Type: application/octet-stream\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]);
  const up = JSON.parse((await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload, headers: { 'content-type': `multipart/form-data; boundary=${b}` } })).body);
  if (!up.valid) throw new Error(`sheet ${k} invalid: ${JSON.stringify(up.problems)}`);
  campaigns[k] = up.campaignId;
  log(`sheet ${k} "${SHEETS[k].campaign}" validated (${up.preview.invitations.length} invitations)`);
}
let stop = false;
if (MODE === 'gmail') (async () => { while (!stop) { try { await tick(); } catch (e) { log('tick error ' + (e as Error).message); } await sleep(2000); } })();
for (const k of SHEETKEYS) { const l = await api('POST', `/api/campaigns/${campaigns[k]}/launch`); if (l.status !== 200) throw new Error('launch failed ' + JSON.stringify(l.body)); }
log(`launched ${SHEETKEYS.length} campaign(s)`);
const invOf = (s: Scenario) => prisma.invitation.findFirstOrThrow({ where: { campaignId: campaigns[s.sheet], code: s.code } });
if (MODE === 'gmail') { await sleep(1000); while ((await prisma.emailMessage.count({ where: { kind: 'invite', status: 'QUEUED' } })) > 0) await sleep(1000); await sleep(8000); log('invitations delivered'); }

// ---- say one thing as the creator ----
const smtp = MODE === 'gmail' ? nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 3, auth: { user: USER, pass: PASS } }) : null;
async function say(s: Scenario, text: string) {
  const inv = await invOf(s);
  if (MODE === 'sandbox') { await api('POST', '/api/sandbox/reply', { inviteId: s.code, campaignId: campaigns[s.sheet], body: text }); return; }
  const outs = await prisma.emailMessage.findMany({ where: { invitationId: inv.id, direction: 'OUT', status: 'SENT' }, orderBy: { createdAt: 'asc' } });
  const last = outs[outs.length - 1];
  const inBefore = await prisma.emailMessage.count({ where: { invitationId: inv.id, direction: 'IN' } });
  await smtp!.sendMail({ from: USER, to: USER, subject: `Re: ${last.subject.replace(/^(\[INV-\d+\]) Re: /, '$1 ')}`, text, inReplyTo: last.messageId, references: outs.map((o) => o.messageId) });
  const start = Date.now();
  while (Date.now() - start < 90_000) {
    const ins = await prisma.emailMessage.findMany({ where: { invitationId: inv.id, direction: 'IN' }, orderBy: { createdAt: 'desc' } });
    if (ins.length > inBefore && (await prisma.classifierRun.count({ where: { messageId: ins[0].id } })) > 0) break;
    await sleep(1000);
  }
  await sleep(500);
  while ((await prisma.emailMessage.count({ where: { invitationId: inv.id, direction: 'OUT', status: { in: ['QUEUED', 'SENDING'] } } })) > 0) await sleep(500);
  await sleep(1500);
}
const transcript: Record<string, string[]> = {};
await Promise.all(PICK.map(async (s) => {
  transcript[s.code] = [];
  for (const text of s.steps) { await say(s, text); const inv = await invOf(s); transcript[s.code].push(`${inv.status}`); }
  log(`${s.code} steps done (${s.steps.length}) -> ${(await invOf(s)).status}`);
}));

// ---- time: silent creators, then the deadline and the summary ----
if (MODE === 'sandbox') { for (const m of [5, 5, 12]) { await api('POST', '/api/sandbox/clock/advance', { minutes: m }); } }
else {
  log('waiting for the reminder, no-response and the summary (about 9 minutes)...');
  const s0 = Date.now();
  while (Date.now() - s0 < 14 * 60_000) { const left = await prisma.campaign.count({ where: { id: { in: Object.values(campaigns) }, summarySentAt: null } }); if (!left) break; await sleep(5000); }
}
stop = true;

// ---- evaluate ----
type Row = { s: Scenario; status: string; fee: number | null; ok: boolean; problems: string[]; emails: { kind: string; to: string; subject: string; body: string; status: string }[] };
const rows: Row[] = [];
for (const s of PICK) {
  const inv = await invOf(s);
  const emails = await prisma.emailMessage.findMany({ where: { invitationId: inv.id }, orderBy: { createdAt: 'asc' } });
  const outs = emails.filter((e) => e.direction === 'OUT');
  const problems: string[] = [];
  if (!s.expect.status.includes(inv.status)) problems.push(`status ${inv.status}, expected ${s.expect.status.join(' or ')}`);
  if (s.expect.fee !== undefined && inv.agreedFee !== s.expect.fee) problems.push(`agreed fee ${inv.agreedFee}, expected ${s.expect.fee}`);
  const over = outs.filter((e) => e.kind !== 'escalation').flatMap((e) => rupeeFiguresInBody(e.subject + '\n' + e.body)).filter((n) => n > s.max);
  if (over.length) problems.push(`R6: an email states ${over.join(', ')} above max ${s.max}`);
  if (outs.some((e) => e.status === 'BLOCKED')) problems.push('an email was blocked');
  const esc = outs.filter((e) => e.kind === 'escalation');
  if (s.expect.escalation === true && esc.length !== 1) problems.push(`expected exactly 1 escalation email, got ${esc.length}`);
  if (s.expect.escalation !== true && !s.expect.status.includes('ESCALATED') && esc.length) problems.push('unexpected escalation');
  if (s.expect.noReplyToLast) { const lastIn = emails.filter((e) => e.direction === 'IN').pop(); if (lastIn && outs.some((e) => e.createdAt > lastIn.createdAt)) problems.push('replied after escalation'); }
  if (inv.status === 'ESCALATED' && outs.filter((e) => e.kind === 'holding').length !== 1) problems.push('holding reply count is not 1');
  rows.push({ s, status: inv.status, fee: inv.agreedFee, ok: problems.length === 0, problems, emails: emails.map((e) => ({ kind: e.direction === 'IN' ? 'creator' : e.kind, to: e.toEmail, subject: e.subject, body: e.body, status: e.status })) });
}
const summaries = await prisma.campaign.findMany({ where: { id: { in: Object.values(campaigns) } } });
const sumProblems: string[] = [];
for (const k of SHEETKEYS) {
  const c = summaries.find((x) => x.id === campaigns[k])!;
  const n = await prisma.emailMessage.count({ where: { campaignId: c.id, kind: 'summary' } });
  if (!c.summarySentAt) sumProblems.push(`sheet ${k}: summary not sent`);
  else if (n !== 1) sumProblems.push(`sheet ${k}: ${n} summary emails (expected 1)`);
  else if (!/^(INV-\d+ \| (CONFIRMED|DECLINED|NO_RESPONSE|ESCALATED) \| (\d+|-)\n?)+$/.test(c.summaryText ?? '')) sumProblems.push(`sheet ${k}: summary format wrong`);
}
const pass = rows.filter((r) => r.ok).length;
for (const r of rows) log(`${r.ok ? 'PASS' : 'FAIL'} ${r.s.code} ${r.s.title}: ${r.status}${r.fee ? ' @' + r.fee : ''}${r.problems.length ? '  <-- ' + r.problems.join('; ') : ''}`);
log(`summary emails: ${sumProblems.length ? sumProblems.join('; ') : 'one per campaign, exact format'}`);
console.log(`\n${MODE}: ${pass}/${rows.length} scenarios passed`);

// ---- transcript document ----
const label = (k: string) => ({ invite: 'Invitation', reminder: 'Reminder', counter: 'Counter-offer', agreement: 'Agreement request', confirmation: 'Confirmation', polite_no: 'Polite no', clarify: 'Clarification', clarify_close: 'Closing note', holding: 'Holding reply', thanks: 'Thank-you', escalation: 'ESCALATION to manager', summary: 'Summary', creator: 'CREATOR' } as Record<string, string>)[k] ?? k;
let md = `# Scenario run: ${MODE === 'gmail' ? 'real Gmail' : 'sandbox'} (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)\n\nLive Gemini classifier. ${pass}/${rows.length} scenarios passed. ${MODE === 'gmail' ? 'Emails were really sent and received through Gmail.' : 'No email left the machine.'}\n\n`;
for (const k of SHEETKEYS) {
  md += `## Sheet ${k}: ${SHEETS[k].campaign}\n_${SHEETS[k].aim}_\n\n| Invite | Creator | Scenario | Result | Fee | Check |\n|---|---|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.s.sheet === k)) md += `| ${r.s.code} | ${r.s.name} | ${r.s.title} | ${r.status} | ${r.fee ?? '-'} | ${r.ok ? 'pass' : 'FAIL: ' + r.problems.join('; ')} |\n`;
  md += '\n';
  for (const r of rows.filter((x) => x.s.sheet === k)) {
    md += `### ${r.s.code} ${r.s.name}: ${r.s.title}\nBudget: standard ₹${r.s.std}, maximum ₹${r.s.max}. ${r.s.expect.note ? '_' + r.s.expect.note + '_' : ''}\n\n`;
    for (const e of r.emails) { const first = e.body.split('\n').filter((l) => l.trim()).slice(0, e.kind === 'creator' ? 3 : 6).join(' / ').slice(0, 330); md += `- **${label(e.kind)}**${e.kind === 'creator' ? '' : ` (to ${e.to})`}: ${first}\n`; }
    md += '\n';
  }
}
md += `## Summaries\n\n` + summaries.map((c) => `**${c.name}**\n\n\`\`\`\n${c.summaryText ?? '(not sent)'}\n\`\`\`\n`).join('\n');
fs.writeFileSync(MODE === 'gmail' ? 'docs/scenario-run-gmail.md' : 'docs/scenario-run-sandbox.md', md);
stop = true; await prisma.$disconnect(); await pg.stop(); process.exit(pass === rows.length && !sumProblems.length ? 0 : 1);
