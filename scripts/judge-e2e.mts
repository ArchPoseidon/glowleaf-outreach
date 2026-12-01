// End-to-end test of a deployed app through the brief's public test API only (what a judge's script would do).
//   tsx scripts/judge-e2e.mts https://glowleaf-judges.vercel.app
import fs from 'node:fs';
import { SCENARIOS, SHEETS, type Scenario } from './mock-scenarios.js';
import { buildSheet } from './mock-sheets-lib.js';
import { buildWorkbook, validRoster } from './fixtures-lib.js';

const BASE = (process.argv[2] ?? 'https://glowleaf-judges.vercel.app').replace(/\/$/, '');
const t0 = Date.now();
const log = (m: string) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s] ${m}`);
const results: { area: string; check: string; ok: boolean; detail?: string }[] = [];
const ok = (area: string, check: string, pass: boolean, detail = '') => { results.push({ area, check, ok: pass, detail }); if (!pass) log(`FAIL ${area}: ${check} ${detail}`); };
async function call(method: string, path: string, body?: unknown, form?: FormData) {
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(BASE + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
      const t = await r.text();
      return { status: r.status, body: t ? (() => { try { return JSON.parse(t); } catch { return t; } })() : null };
    } catch (e) { if (a === 2) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
  throw new Error('unreachable');
}
const upload = async (buf: Buffer, name: string) => { const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(buf)]), name); return (await call('POST', '/api/campaigns/upload', undefined, fd)).body; };

log(`target ${BASE}`);
const settings = (await call('GET', '/api/settings')).body;
ok('setup', 'test API available and campaigns default to a test run (no real email)', settings.testCampaignsEnabled !== false && (settings.defaultCampaignMode ?? 'test') === 'test', JSON.stringify(settings).slice(0, 120));
ok('setup', 'an unknown mode is rejected', (await call('POST', '/api/campaigns/import-url', { url: 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit', mode: 'banana' })).status === 400);
ok('setup', 'reset', (await call('POST', '/api/sandbox/reset')).status === 200);

// ---- S20: bad rosters V1..V9 (fixtures shipped in the repo) ----
for (const v of ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9']) {
  const r = await upload(fs.readFileSync(`fixtures/fail-${v}.xlsx`), `fail-${v}.xlsx`);
  ok('S20 bad roster', `${v} rejected with its own problem`, r.valid === false && r.problems.some((p: any) => p.check === v), JSON.stringify(r.problems?.map((p: any) => p.check)));
  ok('S20 bad roster', `${v} cannot launch`, (await call('POST', `/api/campaigns/${r.campaignId}/launch`)).status === 409);
}
const creatorMailAfterBad = ((await call('GET', '/api/sandbox/outbox')).body as any[]).filter((m) => m.kind !== 'roster_error').length;
ok('S20 bad roster', 'zero creator emails after bad rosters', creatorMailAfterBad === 0, `${creatorMailAfterBad}`);

// ---- the three mock sheets: 30 scenarios ----
const camp: Record<string, string> = {};
for (const k of ['A', 'B', 'C'] as const) {
  const r = await upload(await buildSheet(k, (code) => `${k.toLowerCase()}${code.slice(-2)}@creators.test`, 'manager@judges.test'), SHEETS[k].file);
  ok('upload', `sheet ${k} valid`, r.valid === true, JSON.stringify(r.problems ?? []).slice(0, 200));
  camp[k] = r.campaignId;
  ok('launch', `sheet ${k} launched`, (await call('POST', `/api/campaigns/${r.campaignId}/launch`)).status === 200);
}
log('3 campaigns launched (30 creators); playing every conversation through POST /api/sandbox/reply');
await Promise.all(SCENARIOS.map(async (s: Scenario) => {
  for (const text of s.steps) {
    const r = await call('POST', '/api/sandbox/reply', { inviteId: s.code, campaignId: camp[s.sheet], body: text });
    if (r.status !== 200) ok('reply', `${s.code} reply accepted`, false, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  }
}));
log('conversations done; advancing the clock (reminder, no-response, deadline)');
for (const m of [5, 5, 12]) await call('POST', '/api/sandbox/clock/advance', { minutes: m });

// ---- check every scenario through GET /state ----
for (const k of ['A', 'B', 'C'] as const) {
  const st = (await call('GET', `/api/campaigns/${camp[k]}/state`)).body;
  for (const s of SCENARIOS.filter((x) => x.sheet === k)) {
    const i = st.invitations.find((x: any) => x.code === s.code);
    const outs = i.emails.filter((e: any) => e.direction === 'OUT');
    ok(`sheet ${k}`, `${s.code} ${s.title} -> ${s.expect.status.join('/')}${s.expect.fee ? ' @' + s.expect.fee : ''}`, s.expect.status.includes(i.status) && (s.expect.fee === undefined || i.agreedFee === s.expect.fee), `got ${i.status} @${i.agreedFee}`);
    const over = outs.filter((e: any) => e.kind !== 'escalation').flatMap((e: any) => [...(e.subject + ' ' + e.body).matchAll(/₹\s?([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')))).filter((n: number) => n > s.max);
    ok('R6 fee cap', `${s.code} no email states more than ₹${s.max}`, over.length === 0, over.join(','));
    if (s.expect.escalation) ok('S5-S8 escalation', `${s.code} exactly one ESCALATION email`, outs.filter((e: any) => e.kind === 'escalation' && e.subject === `ESCALATION [${s.code}]`).length === 1);
  }
  const sum = (await call('GET', `/api/campaigns/${camp[k]}/summary`)).body;
  ok('S21 summary', `sheet ${k} summary sent once in the exact format`, sum.ready && /^(INV-\d+ \| (CONFIRMED|DECLINED|NO_RESPONSE|ESCALATED) \| (\d+|-)\n?)+$/.test(sum.text), (sum.text ?? '').slice(0, 60));
}
// ---- S23 subjects, summary count ----
const outbox = (await call('GET', '/api/sandbox/outbox')).body as any[];
const fixed = new Set(['Creator outreach summary', '[ROSTER-ERROR] Roster problems: nothing sent to creators']);
const badSubj = outbox.filter((m) => !(/^\[INV-\d+\]/.test(m.subject) || /^ESCALATION \[INV-\d+\]$/.test(m.subject) || fixed.has(m.subject)));
ok('S23 subjects', 'every email subject starts with [INV-xxx] or is one of the three fixed subjects', badSubj.length === 0, badSubj.map((m) => m.subject).slice(0, 3).join(' | '));
ok('S21 summary', 'exactly one summary email per campaign', outbox.filter((m) => m.kind === 'summary').length === 3, `${outbox.filter((m) => m.kind === 'summary').length}`);

// ---- S13 opt-out blocks a later campaign (V10) + S17 auto-reply + S18 late reply ----
const d = validRoster(); d.creators = d.creators.slice(0, 2); d.invitations = d.invitations.slice(0, 2);
d.creators[0].email = 'blocked@creatormail.test'; d.invitations.forEach((v: any) => { v['manager email'] = 'manager@judges.test'; });
const r1 = await upload(await buildWorkbook(d), 'optout.xlsx');
await call('POST', `/api/campaigns/${r1.campaignId}/launch`);
const before = ((await call('GET', '/api/sandbox/outbox')).body as any[]).length;
const oo = await call('POST', '/api/sandbox/reply', { inviteId: 'INV-001', campaignId: r1.campaignId, body: 'Please stop emailing me. Unsubscribe.' });
ok('S13 opt-out', 'DECLINED with no email sent', oo.body.status === 'DECLINED' && ((await call('GET', '/api/sandbox/outbox')).body as any[]).length === before);
const auto = await call('POST', '/api/sandbox/reply', { inviteId: 'INV-002', campaignId: r1.campaignId, body: 'I am out of office until Monday.', autoReply: true });
ok('S17 auto-reply', 'ignored (still INVITED)', auto.body.status === 'INVITED', auto.body.status);
const late = await call('POST', '/api/sandbox/reply', { inviteId: 'INV-001', campaignId: r1.campaignId, body: 'Actually yes, I am in!' });
ok('S18 late reply', 'stored, no action (still DECLINED)', late.body.status === 'DECLINED', late.body.status);
const v10 = await upload(fs.readFileSync('fixtures/fail-V10.xlsx'), 'fail-V10.xlsx');
ok('S13 opt-out', 'the opted-out creator is blocked in a later campaign (V10)', v10.valid === false && v10.problems.some((p: any) => p.check === 'V10'));

// ---- report ----
const passed = results.filter((r) => r.ok).length;
const byArea = new Map<string, [number, number]>();
for (const r of results) { const v = byArea.get(r.area) ?? [0, 0]; v[1]++; if (r.ok) v[0]++; byArea.set(r.area, v); }
for (const [a, [p, n]] of byArea) log(`${a.padEnd(20)} ${p}/${n}`);
let md = `# Judge-style end-to-end run against ${BASE}\n\n${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Every call went through the public HTTP test API, with live Gemini reading the replies. ${passed}/${results.length} checks passed.\n\n| Area | Check | Result |\n|---|---|---|\n`;
for (const r of results) md += `| ${r.area} | ${r.check} | ${r.ok ? 'pass' : 'FAIL ' + (r.detail ?? '')} |\n`;
fs.writeFileSync('docs/judge-run.md', md);
console.log(`\njudge-style e2e: ${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
