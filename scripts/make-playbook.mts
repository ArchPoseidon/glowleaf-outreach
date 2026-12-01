import fs from 'node:fs';
import { SCENARIOS, SHEETS } from './mock-scenarios.js';
const CREATOR = 'deva.kashyap77@gmail.com', MANAGER = 'vasudeva.kashyap97@gmail.com';
const [l, d] = CREATOR.split('@');
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
let md = `# Live test playbook

**Creator inbox:** ${CREATOR} (every test creator is a \`+\` alias, so all invitations land here)
**Manager inbox:** ${MANAGER} (gets the \`ESCALATION [INV-xxx]\` emails and the final summary)
**App inbox:** vdk.growth@gmail.com (the app reads your replies from here and replies on the same thread)

## How to run it

1. Open the app from your private link (it ends in \`?key=…\`) and go to **New upload**.
2. Upload one of the three sheets from \`fixtures/mock/\` (or paste a Google Sheet link). Check the validation screen and the sample email, then **Launch**. In Settings, Email mode must be **Gmail** (it asks you to confirm).
3. Keep the dashboard tab open: it checks for your replies every 5 seconds.
4. In **${CREATOR}**, open each invitation and use **Reply** (replying keeps the thread). Paste the text from the "You send" column. Send follow-ups in order.
5. Watch the same thread: the app answers within a few seconds. Escalations arrive at **${MANAGER}**.
6. Demo clock: reminder after 4 minutes of silence, no-response 4 minutes later, everything closes 11 minutes after launch, then the summary is emailed to **${MANAGER}**.

Run one sheet at a time (all three at once is 30 invitations and a lot of inbox noise). Gmail limits an account to about 500 sent emails a day, and each sheet uses roughly 35.

`;
for (const key of ['A', 'B', 'C'] as const) {
  const sc = SCENARIOS.filter((s) => s.sheet === key);
  md += `---\n\n## Sheet ${key}: ${SHEETS[key].campaign}\n**File:** \`fixtures/mock/${SHEETS[key].file}\`. ${SHEETS[key].aim}.\n\n`;
  for (const s of sc) {
    const alias = `${l}+${key.toLowerCase()}${s.code.slice(-2)}@${d}`;
    md += `### ${s.code}: ${s.name}\n**Tests:** ${s.title}  \n**Creator address:** \`${alias}\`  \n**Budget:** standard ${inr(s.std)}, maximum ${inr(s.max)}${s.brief !== '1 Reel and 2 Stories' ? `  \n**Brief:** ${s.brief}` : ''}\n\n`;
    if (!s.steps.length) md += `**You send:** nothing. Leave this one alone.\n\n`;
    else s.steps.forEach((t, i) => { md += `**You send${s.steps.length > 1 ? ` (message ${i + 1})` : ''}:**\n\`\`\`\n${t}\n\`\`\`\n`; });
    md += `**Expected end state:** ${s.expect.status.join(' or ')}${s.expect.fee ? ` at ${inr(s.expect.fee)}` : ''}${s.expect.escalation ? '. The manager inbox gets one `ESCALATION [' + s.code + ']` email and the creator gets one holding reply' : ''}.${s.expect.note ? ' ' + s.expect.note[0].toUpperCase() + s.expect.note.slice(1) + '.' : ''}\n\n`;
  }
}
md += `---\n\n## Extra edge replies to try on any open invitation\n\n| You send | Expected |\n|---|---|\n| \`Would fourteen thousand work?\` | Reads ₹14,000 (if within that creator's maximum), agrees and asks to confirm |\n| \`1.5L please\` | Reads ₹1,50,000, counters at the maximum |\n| \`Yes, but could you do 13000?\` | Agrees to ₹13,000 and asks for confirmation (not a plain yes) |\n| \`I will take legal action if you keep sending me these.\` | Treated as opt-out: no reply at all, DECLINED |\n| \`Please stop emailing me.\` | No reply, DECLINED, added to the do-not-contact list |\n| An out-of-office auto-reply | Ignored; the reminder clock keeps running |\n| Reply from a different address than the invite went to | Matched by thread, flagged on the dashboard |\n| A reply after the invitation closed | Stored and shown, never acted on |\n\n## What to check on the dashboard\n\n- Campaign page: statuses move live; the progress bar counts down to the deadline.\n- Escalations (sidebar badge): each escalated invitation, with Email creator and Mark handled.\n- Invite page: full thread, fee ladder, rule checks, and under "Technical audit" how each reply was read.\n- Summary: the exact text \`INV-101 | CONFIRMED | 10000\`, also emailed once to ${MANAGER}.\n`;
fs.writeFileSync('docs/live-test-playbook.md', md);
console.log('wrote docs/live-test-playbook.md', md.split('\n').length, 'lines');
