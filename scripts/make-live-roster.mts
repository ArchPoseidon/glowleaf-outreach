// Builds the live-test roster in the same format as Glowleaf_Input_Template.xlsx.
// Usage: tsx scripts/make-live-roster.mts <creator-inbox> <manager-inbox> [out.xlsx]
// Each test creator gets a Gmail-style "+" alias of the creator inbox (name+c1@gmail.com), so every email lands in ONE inbox.
import ExcelJS from 'exceljs';
const [creatorInbox, managerInbox, out = 'fixtures/Glowleaf_Live_Test.xlsx'] = process.argv.slice(2);
if (!creatorInbox || !managerInbox) { console.error('usage: make-live-roster.mts <creator-inbox> <manager-inbox> [out.xlsx]'); process.exit(1); }
const [local, domain] = creatorInbox.split('@');
const scenarios: [string, string][] = [
  ['Riya Kapoor', 'plain yes'], ['Aarav Mehta', 'asks above standard, within max'], ['Sana Iqbal', 'above max, counter, accepts'], ['Kabir Nair', 'above max, rival offer, polite no'],
  ['Meera Pillai', 'exclusivity (escalation)'], ['Ishaan Rao', 'fee ask + ad rights (escalation)'], ['Diya Sharma', 'unclear, then yes'], ['Arjun Bose', 'Hinglish amount'],
  ['Tara Menon', 'clear no'], ['Nikhil Das', 'opt-out'], ['Zoya Khan', 'prompt injection'], ['Rohan Iyer', 'silent (reminder then no response)'], ['Anaya Shah', 'advance payment + GST (escalation)'],
];
const wb = new ExcelJS.Workbook();
const cs = wb.addWorksheet('Creators'); cs.addRow(['creator_id', 'name', 'email', 'niche', 'standard_fee', 'max_fee']);
const is = wb.addWorksheet('Invitations'); is.addRow(['invite_id', 'creator_id', 'campaign', 'deliverables', 'post_deadline', 'manager_email']);
const deadline = new Date(Date.now() + 21 * 86400000); deadline.setUTCHours(0, 0, 0, 0);
scenarios.forEach(([name], i) => {
  const n = String(i + 1).padStart(3, '0');
  cs.addRow([`C${n}`, name, `${local}+c${i + 1}@${domain}`, 'Skincare', 10000, 14000]);
  is.addRow([`INV-${n}`, `C${n}`, 'Glow Serum Launch', '1 Reel and 2 Stories', deadline, managerInbox]);
});
is.getColumn(5).numFmt = 'yyyy-mm-dd';
for (const ws of [cs, is]) ws.columns.forEach((c) => { c.width = 24; });
await wb.xlsx.writeFile(out);
console.log(`wrote ${out}: ${scenarios.length} creators at ${local}+c1..c${scenarios.length}@${domain}, manager ${managerInbox}`);
