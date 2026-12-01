import ExcelJS from 'exceljs';
import { SHEETS, bySheet } from './mock-scenarios.js';
/** Builds one mock sheet in the owner's template format. creatorEmail(tag) maps a scenario to the creator's address. */
export async function buildSheet(key: 'A' | 'B' | 'C', creatorEmail: (code: string) => string, managerEmail: string, days = 28, only?: Set<string>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const cs = wb.addWorksheet('Creators'); cs.addRow(['creator_id', 'name', 'email', 'niche', 'standard_fee', 'max_fee']);
  const is = wb.addWorksheet('Invitations'); is.addRow(['invite_id', 'creator_id', 'campaign', 'deliverables', 'post_deadline', 'manager_email']);
  const deadline = new Date(Date.now() + days * 86400000); deadline.setUTCHours(0, 0, 0, 0);
  for (const s of bySheet(key).filter((x) => !only || only.has(x.code))) {
    const n = s.code.slice(-3);
    cs.addRow([`C${n}`, s.name, creatorEmail(s.code), 'Skincare', s.std, s.max]);
    is.addRow([s.code, `C${n}`, SHEETS[key].campaign, s.brief, deadline, managerEmail]);
  }
  is.getColumn(5).numFmt = 'yyyy-mm-dd';
  for (const ws of [cs, is]) ws.columns.forEach((c) => { c.width = 26; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** One sheet from any list of scenarios (all in one campaign). */
export async function buildSheetFrom(list: import('./mock-scenarios.js').Scenario[], campaign: string, creatorEmail: (code: string) => string, managerEmail: string, days = 28): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const cs = wb.addWorksheet('Creators'); cs.addRow(['creator_id', 'name', 'email', 'niche', 'standard_fee', 'max_fee']);
  const is = wb.addWorksheet('Invitations'); is.addRow(['invite_id', 'creator_id', 'campaign', 'deliverables', 'post_deadline', 'manager_email']);
  const deadline = new Date(Date.now() + days * 86400000); deadline.setUTCHours(0, 0, 0, 0);
  for (const s of list) { const n = s.code.slice(-3); cs.addRow([`C${n}`, s.name, creatorEmail(s.code), 'Skincare', s.std, s.max]); is.addRow([s.code, `C${n}`, campaign, s.brief, deadline, managerEmail]); }
  is.getColumn(5).numFmt = 'yyyy-mm-dd';
  for (const ws of [cs, is]) ws.columns.forEach((c) => { c.width = 26; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
