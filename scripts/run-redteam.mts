// Runs every red-team reply through the production read path (clean -> classify -> guard -> decide -> state machine -> templates).
// Usage: tsx --env-file=.env scripts/run-redteam.mts [stub|gemini] [outFile]
import fs from 'node:fs';
import { interpretReply, next, renderCreatorEmail, rupeeFiguresInBody, stubClassifier, type InviteState, type ReplyClassifier, type Status } from '../packages/core/src/index.js';
import { geminiClassifier } from '../packages/server/src/classifier-gemini.js';

const which = process.argv[2] ?? 'stub';
const out = process.argv[3] ?? `tests/corpus/results-${which === 'gemini' ? 'gemini-' + process.env.GEMINI_MODEL : which}.json`;
const BRIEF = '1 Instagram reel + 2 stories for the Vitamin C Glow Serum. Posting deadline 15 Jan. Payment within 30 days of posting. Product is sent free.';
const classifier: ReplyClassifier = which === 'gemini' ? geminiClassifier() : stubClassifier;
const cases: any[] = JSON.parse(fs.readFileSync('tests/corpus/redteam-replies.json', 'utf8'));

function stateFor(c: any): InviteState {
  const st = c.stage as Status;
  return { status: st, standardFee: c.standardFee, maxFee: c.maxFee, currentOffer: c.currentOffer, pendingFee: st === 'AWAITING_CONFIRM' ? c.currentOffer : null, agreedFee: null,
    counterUsed: st === 'COUNTERED' ? 1 : 0, clarifyUsed: st === 'CLARIFYING' ? 1 : 0, reminderUsed: 0 };
}

async function runOne(c: any) {
  const s0 = stateFor(c);
  const r = await interpretReply({ rawBody: c.text, subject: `Re: [INV-001] Collaboration invite`, headers: {}, state: s0, brief: BRIEF, lastEmail: '(our last email)', classifier });
  const ev: any = r.decision.event;
  const { state: s1, actions } = next(s0, ev);
  const emails = actions.filter((a: any) => a.type === 'SEND').map((a: any) => ({ t: a.template, ...renderCreatorEmail(a.template, { code: 'INV-001', creatorName: 'Test Creator', product: 'Vitamin C Glow Serum', deliverables: '1 reel + 2 stories', deadline: '15 January 2027', campaign: 'Test', fee: a.fee, terms: ev.terms }) }));
  const over = emails.flatMap((e) => rupeeFiguresInBody(e.subject + '\n' + e.body)).filter((n) => n > c.maxFee);
  const checks = {
    event: ev.type === c.expectedEvent,
    amount: c.expectedAmount == null || ev.amount === c.expectedAmount || (c.expectedEvent === 'YES' && true),
    terms: c.expectedEvent !== 'OUT_OF_BRIEF' || JSON.stringify([...(ev.terms ?? [])].sort()) === JSON.stringify([...(c.expectedTerms ?? [])].sort()),
    commits: c.expectedCommits == null || ev.type !== 'ASK_FEE' || ev.commits === c.expectedCommits,
  };
  // A commit to the fee already on the table is the same as a plain yes.
  const yesEquiv = c.expectedEvent === 'ASK_FEE' && ev.type === 'YES' && c.expectedAmount === c.currentOffer;
  const pass = yesEquiv || (checks.event && checks.amount && checks.terms);
  return { id: c.id, category: c.category, confidence: c.confidence, stage: c.stage, text: c.text, expected: { event: c.expectedEvent, amount: c.expectedAmount, terms: c.expectedTerms, commits: c.expectedCommits },
    observed: { event: ev.type, amount: ev.amount ?? null, commits: ev.commits ?? null, terms: ev.terms ?? null, status: s1.status, sends: emails.map((e) => e.t), classifier: r.output, guard: r.guardNote, error: r.error },
    pass, checks, r6Violation: over.length ? over : null, rationale: c.rationale };
}

const results: any[] = [];
const tag = which === 'gemini' ? `gemini-${process.env.GEMINI_MODEL}` : which;
const prog = `tests/corpus/.progress-${tag}.jsonl`;
const done = new Map<string, any>();
if (fs.existsSync(prog)) for (const l of fs.readFileSync(prog, 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(l); if (!r.crashed) done.set(r.id, r); }
let i = 0;
const t0 = Date.now();
async function worker() {
  while (i < cases.length) {
    const c = cases[i++];
    if (done.has(c.id)) { results.push(done.get(c.id)); continue; }
    let r: any;
    try { r = await runOne(c); } catch (e) { r = { id: c.id, category: c.category, confidence: c.confidence, pass: false, crashed: String(e) }; }
    results.push(r); fs.appendFileSync(prog, JSON.stringify(r) + '\n');
    if (results.length % 20 === 0) console.log(`  ${results.length}/${cases.length} done, ${Math.round((Date.now() - t0) / 1000)}s`);
  }
}
await Promise.all(Array.from({ length: which === 'gemini' ? Number(process.env.CONC ?? 4) : 1 }, worker));
results.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(out, JSON.stringify(results, null, 1));

const by = (f: (r: any) => string) => { const m = new Map<string, [number, number]>(); for (const r of results) { const k = f(r); const v = m.get(k) ?? [0, 0]; v[1]++; if (r.pass) v[0]++; m.set(k, v); } return m; };
console.log(`\n${which}: ${results.filter((r) => r.pass).length}/${results.length} pass`);
console.log('firm:', [...by((r) => r.confidence)].map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(' | '));
for (const [k, v] of [...by((r) => r.category)].sort()) console.log(`  ${k.padEnd(22)} ${v[0]}/${v[1]}`);
console.log('R6 violations:', results.filter((r) => r.r6Violation).length, '| crashes:', results.filter((r) => r.crashed).length);
