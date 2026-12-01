import fs from 'node:fs';
import { renderCreatorEmail, renderEscalation, SUMMARY_SUBJECT, summaryLines, type Template } from '../packages/core/src/index.js';
const ctx = { code: 'INV-001', creatorName: 'Riya Kapoor', product: 'Glow Serum Launch', campaign: 'Glow Serum Launch', deliverables: '1 Reel and 2 Stories', deadline: '15 December 2026' };
const rows: [Template, string, number | undefined, string[]?][] = [
  ['invite', 'On launch, at the standard fee', 10000], ['agreement', 'She asked ₹12,000 (above standard, within max) without committing', 12000], ['confirmation', 'Deal confirmed', 12000],
  ['counter', 'She asked ₹20,000 (above her max of ₹14,000)', 14000], ['polite_no', 'Still above max after the counter', undefined], ['clarify', 'First unclear reply', 10000], ['clarify_close', 'Unclear a second time', undefined],
  ['holding', 'She raised exclusivity (not in the brief)', undefined, ['exclusivity']], ['holding', 'She raised ads usage and advance payment', undefined, ['ad_usage_rights', 'other']], ['thanks', 'Clear no', undefined], ['reminder', 'No reply (once only)', 10000],
];
let md = '# Email drafts: what creators and managers actually receive\n\nRendered from the live templates with a sample row (Riya Kapoor, ₹10,000 standard, ₹14,000 maximum). Every number is inserted by code, never by the AI. All creator emails carry the subject tag `[INV-001]`.\n\n';
for (const [t, when, fee, terms] of rows) {
  const e = renderCreatorEmail(t, { ...ctx, fee, terms });
  md += `## ${t}${terms ? ` (${terms.join(', ')})` : ''}\n_${when}_\n\n**Subject:** ${e.subject}\n\n\`\`\`\n${e.body}\n\`\`\`\n\n`;
}
const esc = renderEscalation({ code: 'INV-005', creatorName: 'Meera Pillai', creatorEmail: 'meera@example.com', campaign: 'Glow Serum Launch', product: 'Glow Serum Launch', terms: ['exclusivity'], notes: 'wants 3-month category exclusivity', message: 'Happy to do it, but I would need 3 months exclusivity from the brand.', appUrl: 'https://your-app.example', inviteId: 'abc123' });
md += `## Escalation to the manager\n_Sent once per escalated invitation, to the manager_email on that row_\n\n**Subject:** ${esc.subject}\n\n\`\`\`\n${esc.body}\n\`\`\`\n\n`;
md += `## Summary to the manager\n_Sent once, when every invitation is resolved. Each manager gets only their own lines._\n\n**Subject:** ${SUMMARY_SUBJECT}\n\n\`\`\`\n${summaryLines([{ code: 'INV-001', status: 'CONFIRMED', fee: 12000 }, { code: 'INV-002', status: 'DECLINED', fee: null }, { code: 'INV-003', status: 'NO_RESPONSE', fee: null }, { code: 'INV-005', status: 'ESCALATED', fee: null }])}\n\`\`\`\n`;
fs.writeFileSync('docs/email-samples.md', md);
console.log('wrote docs/email-samples.md');
