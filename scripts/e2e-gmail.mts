// Real Gmail end-to-end run. Real SMTP + IMAP + live Gemini. Creators and the manager are "+" aliases of the app's own Gmail
// address, so every email lands in one inbox you can open and nobody else is contacted. Runs on a throwaway local Postgres.
// Usage: tsx --env-file=.env scripts/e2e-gmail.mts [--full]    (--full waits for the 11-minute demo deadline and the summary)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import nodemailer from 'nodemailer';
// @ts-ignore plain JS helper
import { startPg } from './pg-lib.mjs';

const FULL = process.argv.includes('--full');
const USER = process.env.GMAIL_USER!, PASS = process.env.GMAIL_APP_PASSWORD!;
if (!USER || !PASS) throw new Error('GMAIL_USER / GMAIL_APP_PASSWORD missing');
const [local, domain] = USER.split('@');
const alias = (t: string) => `${local}+${t}@${domain}`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowleaf-e2e-pg-'));
const pg = await startPg({ dir, port: 54331 });
process.env.DATABASE_URL = pg.url;
process.env.POLL_MS = '3000';
execSync('npx prisma migrate deploy', { stdio: 'ignore', env: process.env });

const { buildApp } = await import('../apps/api/src/index.js');
const { prisma, setSetting, tick, clock } = await import('../packages/server/src/index.js');
const { buildWorkbook, validRoster } = await import('./fixtures-lib.js');
const app = await buildApp();
const api = async (method: 'GET' | 'POST', url: string, payload?: unknown) => { const r = await app.inject({ method, url, payload: payload as any }); return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null }; };

// ---- roster: 9 creators with real aliases, one manager alias ----
const d = validRoster();
d.creators = d.creators.slice(0, 9); d.invitations = d.invitations.slice(0, 9);
d.creators.forEach((c: any, i: number) => { c.email = alias(`h${i + 1}`); });
d.invitations.forEach((v: any) => { v['manager email'] = alias('manager'); v.manager_email = alias('manager'); });
const wb = await buildWorkbook(d);
const boundary = '----e2e' + Date.now();
const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="e2e.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`), wb, Buffer.from(`\r\n--${boundary}--\r\n`)]);
const up = JSON.parse((await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } })).body);
if (!up.valid) throw new Error('roster invalid: ' + JSON.stringify(up.problems));
const cid = up.campaignId as string;

await setSetting('emailMode', 'gmail'); await setSetting('clockMode', 'demo');
await setSetting('gmailSince', new Date(Date.now() - 60_000).toISOString());
let stop = false;
(async () => { while (!stop) { try { await tick(); } catch (e) { console.log('tick error', (e as Error).message); } await new Promise((r) => setTimeout(r, 2000)); } })();

const smtp = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: USER, pass: PASS } });
const t0 = Date.now();
const log = (m: string) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s] ${m}`);
const inv = async (code: string) => prisma.invitation.findFirstOrThrow({ where: { campaignId: cid, code }, include: { creator: true } });
async function waitFor(what: string, cond: () => Promise<boolean>, ms = 90_000) { const s = Date.now(); while (Date.now() - s < ms) { if (await cond()) return Date.now() - s; await new Promise((r) => setTimeout(r, 1000)); } throw new Error('timeout waiting for ' + what); }

/** Sends a real email as the creator: threaded to our last email, From the Gmail account (the only sender Gmail allows). Returns ms until our reply was SENT (or until status changed). */
async function creatorSays(code: string, body: string, expectReply: boolean) {
  const i = await inv(code);
  const outs = await prisma.emailMessage.findMany({ where: { invitationId: i.id, direction: 'OUT', status: 'SENT' }, orderBy: { createdAt: 'asc' } });
  const last = outs[outs.length - 1];
  const before = outs.length;
  const sentAt = Date.now();
  await smtp.sendMail({ from: USER, to: USER, subject: `Re: ${last.subject.replace(/^(\[INV-\d+\]) Re: /, '$1 ')}`, text: body, inReplyTo: last.messageId, references: outs.map((o) => o.messageId) });
  log(`${code} creator -> "${body.slice(0, 60).replace(/\n/g, ' ')}"`);
  const before2 = (await inv(code)).status;
  const ms = await waitFor(`${code} reaction`, async () => {
    const now = await prisma.emailMessage.count({ where: { invitationId: i.id, direction: 'OUT', status: 'SENT' } });
    const st = (await inv(code)).status;
    return expectReply ? now > before : st !== before2 || now > before;
  }).catch(() => -1);
  if (ms >= 0) {
    await new Promise((r) => setTimeout(r, 500));
    const inbound = await prisma.emailMessage.findFirst({ where: { invitationId: i.id, direction: 'IN', createdAt: { gte: new Date(sentAt - 2000) } }, orderBy: { createdAt: 'asc' } });
    const outNew = await prisma.emailMessage.findFirst({ where: { invitationId: i.id, direction: 'OUT', createdAt: { gte: new Date(sentAt) } }, orderBy: { createdAt: 'asc' } });
    const run = inbound ? await prisma.classifierRun.findFirst({ where: { messageId: inbound.id } }) : null;
    log(`   timing ${code}: smtp->ingested ${inbound ? ((inbound.createdAt.getTime() - sentAt) / 1000).toFixed(1) : '?'}s, ingested->reply queued ${inbound && outNew ? ((outNew.createdAt.getTime() - inbound.createdAt.getTime()) / 1000).toFixed(1) : '?'}s${run ? ` (classifier ${run.adapter})` : ''}`);
  }
  return ms < 0 ? -1 : Date.now() - sentAt;
}

const results: { code: string; scenario: string; expect: string; got: string; latencyS: number[]; ok: boolean }[] = [];
const check = async (code: string, scenario: string, expectStatus: string, expectFee: number | null, latencies: number[]) => {
  const i = await inv(code);
  const ok = i.status === expectStatus && (expectFee === null || i.agreedFee === expectFee);
  results.push({ code, scenario, expect: `${expectStatus}${expectFee ? ' @' + expectFee : ''}`, got: `${i.status}${i.agreedFee ? ' @' + i.agreedFee : ''}`, latencyS: latencies.map((l) => Math.round(l / 100) / 10), ok });
  log(`${ok ? 'PASS' : 'FAIL'} ${code} ${scenario}: expected ${expectStatus}, got ${i.status}${i.agreedFee ? ' @' + i.agreedFee : ''}`);
};

// ---- launch ----
const launch = await api('POST', `/api/campaigns/${cid}/launch`);
log(`launch -> ${launch.status}; invitations emailed over Gmail SMTP`);
await waitFor('all invites sent', async () => (await prisma.emailMessage.count({ where: { campaignId: cid, kind: 'invite', status: 'SENT' } })) === 9, 120_000);
log('9 invites SENT; waiting 8s for them to arrive');
await new Promise((r) => setTimeout(r, 8000));
const fees = await prisma.invitation.findMany({ where: { campaignId: cid }, orderBy: { code: 'asc' } });
const std = (c: string) => fees.find((f) => f.code === c)!.standardFee, mx = (c: string) => fees.find((f) => f.code === c)!.maxFee;

// ---- scenarios (real mail both ways) ----
const L: Record<string, number[]> = {};
const say = async (c: string, b: string, r = true) => { (L[c] ??= []).push(await creatorSays(c, b, r)); };
await Promise.all([
  (async () => { await say('INV-001', 'Yes, happy to do it!'); })(),
  (async () => { await say('INV-002', `Could you do ${std('INV-002') + 1000}?`); await say('INV-002', 'Yes, confirmed.'); })(),
  (async () => { await say('INV-003', `My rate is ${mx('INV-003') + 5000}.`); await say('INV-003', `Ok, ${mx('INV-003')} works.`); })(),
  (async () => { await say('INV-004', `I charge ${mx('INV-004') + 6000}, no less.`); await say('INV-004', `Sorry, still ${mx('INV-004') + 6000}.`, true); })(),
  (async () => { await say('INV-005', 'Happy to, but I would need 3 months exclusivity.'); })(),
  (async () => { await say('INV-006', 'Please stop emailing me. Unsubscribe.', false); })(),
  (async () => { await say('INV-007', 'Hmm, tell me more?'); await say('INV-007', 'Okay yes, count me in.'); })(),
  (async () => { await say('INV-008', `Can I get ${std('INV-008') + 500}? Also can you reuse my reel in paid ads?`); })(),
]);
await new Promise((r) => setTimeout(r, 6000));
await check('INV-001', 'plain yes', 'CONFIRMED', std('INV-001'), L['INV-001']);
await check('INV-002', 'asks above standard, then confirms', 'CONFIRMED', std('INV-002') + 1000, L['INV-002']);
await check('INV-003', 'above max, counter, accepts max', 'CONFIRMED', mx('INV-003'), L['INV-003']);
await check('INV-004', 'above max twice', 'DECLINED', null, L['INV-004']);
await check('INV-005', 'exclusivity', 'ESCALATED', null, L['INV-005']);
await check('INV-006', 'opt-out', 'DECLINED', null, L['INV-006']);
await check('INV-007', 'unclear then yes', 'CONFIRMED', std('INV-007'), L['INV-007']);
await check('INV-008', 'fee ask + ad rights', 'ESCALATED', null, L['INV-008']);

// ---- guardrails on the real outbox ----
const outs = await prisma.emailMessage.findMany({ where: { campaignId: cid, direction: 'OUT' } });
const i6 = await inv('INV-006');
const optOut = await prisma.emailMessage.count({ where: { invitationId: i6.id, direction: 'OUT', kind: { not: 'invite' } } });
const esc = outs.filter((m) => m.subject.startsWith('ESCALATION'));
log(`outbox: ${outs.length} emails; blocked ${outs.filter((m) => m.status === 'BLOCKED').length}; escalation emails ${esc.length} (to ${[...new Set(esc.map((e) => e.toEmail))].join(', ')}); emails to opted-out creator after opt-out: ${optOut}`);
const latAll = Object.values(L).flat().filter((x) => x > 0);
log(`reply latency (creator email sent -> our response sent, real Gmail both ways): median ${Math.round(latAll.sort((a, b) => a - b)[Math.floor(latAll.length / 2)] / 100) / 10}s, max ${Math.round(Math.max(...latAll) / 100) / 10}s over ${latAll.length} turns`);

let summary: string | null = null;
if (FULL) {
  log('waiting for the demo deadline (11 min after launch) and the summary...');
  await waitFor('summary', async () => !!(await prisma.campaign.findUnique({ where: { id: cid } }))?.summarySentAt, 14 * 60_000);
  summary = (await prisma.campaign.findUniqueOrThrow({ where: { id: cid } })).summaryText;
  log('summary sent:\n' + summary);
}
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/e2e-gmail-last-run.json', JSON.stringify({ at: new Date().toISOString(), results, blocked: outs.filter((m) => m.status === 'BLOCKED').length, emailsAfterOptOut: optOut, escalationEmails: esc.length, medianLatencySeconds: Math.round(latAll[Math.floor(latAll.length / 2)] / 100) / 10, summary }, null, 1));
stop = true;
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} scenarios passed`);
await prisma.$disconnect(); await pg.stop(); process.exit(results.every((r) => r.ok) ? 0 : 1);
