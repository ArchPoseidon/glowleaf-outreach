// Roster validation (V1-V10). Pure: takes already-parsed sheets. Config for header mapping is ROSTER_MAPPING below.
export const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The one config file for header mapping. Keys are canonical names; values are accepted headers (normalised: lowercase, no spaces/underscores/symbols). */
export const ROSTER_MAPPING = {
  sheets: { creators: ['creators', 'creator'], invitations: ['invitations', 'invites', 'invitation'] },
  creators: {
    creatorId: ['creatorid', 'id', 'creatorcode'],
    name: ['name', 'creatorname', 'fullname'],
    email: ['email', 'emailaddress', 'creatoremail'],
    niche: ['niche', 'category'],
    standardFee: ['standardfee', 'standardfeeinr', 'standardrate', 'stdfee'],
    maxFee: ['maximumapprovedfee', 'maxapprovedfee', 'maximumfee', 'maxfee', 'maximumapprovedfeeinr', 'approvedmaximum'],
  },
  invitations: {
    inviteId: ['inviteid', 'invitationid', 'invite', 'id'],
    creatorId: ['creatorid', 'creator', 'creatorcode'],
    campaign: ['campaign', 'campaignname'],
    product: ['product', 'productname', 'productcampaign'], // optional: when missing or blank, the campaign name is used as the product
    deliverables: ['deliverables', 'brief', 'deliverablesbrief', 'deliverable'],
    postingDeadline: ['postingdeadline', 'postdeadline', 'deadline', 'postby', 'postingdate', 'postdate', 'postingdue', 'duedate'],
    managerEmail: ['manageremail', 'reporttoemail', 'reporttoemailaddress', 'manager'],
  },
} as const;

export interface RawSheet { name: string; headers: string[]; rows: Record<string, unknown>[] } // rows keyed by original header
export interface RawWorkbook { sheets: RawSheet[] }
export interface Problem { check: string; sheet?: string; row?: number; message: string; fix: string }

export interface ParsedCreator { creatorId: string; name: string; email: string; niche: string; standardFee: number; maxFee: number }
export interface ParsedInvite { inviteId: string; creatorId: string; campaign: string; product: string; deliverables: string; postingDeadline: string; managerEmail: string }
export interface RosterResult {
  ok: boolean;
  problems: Problem[];
  creators: ParsedCreator[];
  invitations: ParsedInvite[];
  managerEmails: string[];
  mapping: { sheet: Record<string, string>; columns: Record<string, Record<string, string>> };
}

export const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const str = (v: unknown) => String(v ?? '').trim();

export function parseFee(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  // Accepts 12000, "12,000", "₹12,000", "Rs. 12000/-", "INR 12000 only", "12k", "1.2 lakh"
  const s = str(v).replace(/[₹,\s]|rs\.?|inr|rupees?|only|\/-|-$/gi, '').toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)(k|thousand|l|lac|lakh|lakhs)?$/);
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * (m[2] ? (m[2] === 'k' || m[2] === 'thousand' ? 1e3 : 1e5) : 1) * 100) / 100;
}

export function parseDate(v: unknown): Date | null {
  if (v instanceof Date) return isNaN(+v) ? null : v;
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date(Date.UTC(1899, 11, 30) + v * 86400000) : null;
  const s = str(v);
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 ? d : null; }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) { const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return d.getUTCMonth() === +m[2] - 1 ? d : null; }
  // "15 Jan 2027", "15 January, 2027", "Jan 15, 2027": read the parts ourselves so the result never depends on the server's time zone
  const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
  if (m) { const mo = MONTH.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) { const d = new Date(Date.UTC(+m[3], mo, +m[1])); return d.getUTCMonth() === mo ? d : null; } }
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (m) { const mo = MONTH.indexOf(m[1].slice(0, 3).toLowerCase()); if (mo >= 0) { const d = new Date(Date.UTC(+m[3], mo, +m[2])); return d.getUTCMonth() === mo ? d : null; } }
  const d = new Date(s);
  return isNaN(+d) ? null : new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function mapColumns(sheet: RawSheet, spec: Record<string, readonly string[]>) {
  const found: Record<string, string> = {};
  for (const [canon, aliases] of Object.entries(spec)) {
    const h = sheet.headers.find((hd) => aliases.includes(norm(hd)));
    if (h) found[canon] = h;
  }
  return found;
}

export function validateRoster(wb: RawWorkbook, opts: { today: Date; dnc: Set<string> }): RosterResult {
  const problems: Problem[] = [];
  const P = (check: string, sheet: string | undefined, row: number | undefined, message: string, fix: string) => problems.push({ check, sheet, row, message, fix });
  const mapping: RosterResult['mapping'] = { sheet: {}, columns: {} };
  const findSheet = (aliases: readonly string[]) => wb.sheets.find((s) => aliases.includes(norm(s.name)));
  const cs = findSheet(ROSTER_MAPPING.sheets.creators);
  const is = findSheet(ROSTER_MAPPING.sheets.invitations);
  if (!cs) P('V1', undefined, undefined, 'The "Creators" sheet is missing.', 'Add a sheet named "Creators" with one row per creator.');
  if (!is) P('V1', undefined, undefined, 'The "Invitations" sheet is missing.', 'Add a sheet named "Invitations" with one row per invitation.');
  const creators: ParsedCreator[] = [];
  const invitations: ParsedInvite[] = [];

  let cc: Record<string, string> = {};
  if (cs) {
    mapping.sheet.creators = cs.name;
    cc = mapColumns(cs, ROSTER_MAPPING.creators);
    mapping.columns.creators = cc;
    for (const k of Object.keys(ROSTER_MAPPING.creators)) if (!cc[k]) P('V5', cs.name, 1, `Column "${k}" is missing on the Creators sheet.`, `Add a column for ${k} to the header row.`);
  }
  let ic: Record<string, string> = {};
  if (is) {
    mapping.sheet.invitations = is.name;
    ic = mapColumns(is, ROSTER_MAPPING.invitations);
    mapping.columns.invitations = ic;
    for (const k of Object.keys(ROSTER_MAPPING.invitations)) if (!ic[k] && k !== 'product') P('V5', is.name, 1, `Column "${k}" is missing on the Invitations sheet.`, `Add a column for ${k} to the header row.`);
  }
  const cell = (row: Record<string, unknown>, cols: Record<string, string>, k: string) => (cols[k] ? row[cols[k]] : undefined);

  // ---- Creators sheet ----
  const creatorRows = new Map<string, { row: number; c: ParsedCreator }>();
  if (cs) {
    const seen = new Map<string, number>();
    const seenEmail = new Map<string, string>();
    cs.rows.forEach((r, i) => {
      const rowNo = i + 2;
      const id = str(cell(r, cc, 'creatorId'));
      const name = str(cell(r, cc, 'name'));
      const email = str(cell(r, cc, 'email'));
      for (const k of ['creatorId', 'name', 'standardFee', 'maxFee']) {
        if (cc[k] && !str(cell(r, cc, k))) P('V5', cs.name, rowNo, `Row ${rowNo} has an empty ${k}${id ? ` (${id})` : ''}.`, `Fill in ${k} on row ${rowNo}.`);
      }
      if (id) {
        if (seen.has(id.toLowerCase())) P('V8', cs.name, rowNo, `Creator ID ${id} appears twice (rows ${seen.get(id.toLowerCase())} and ${rowNo}).`, `Give each creator a unique ID.`);
        else seen.set(id.toLowerCase(), rowNo);
      }
      if (email && EMAIL_RE.test(email)) {
        const key = email.toLowerCase();
        if (seenEmail.has(key)) P('V8', cs.name, rowNo, `${id || 'Row ' + rowNo} has the same email (${email}) as ${seenEmail.get(key)}.`, 'Each creator needs their own email address. Remove the duplicate row or correct the address.');
        else seenEmail.set(key, id || `row ${rowNo}`);
      }
      if (email && !EMAIL_RE.test(email)) P('V6', cs.name, rowNo, `${id || 'Row ' + rowNo} has a malformed email "${email}".`, 'Correct the email address.');
      const std = parseFee(cell(r, cc, 'standardFee'));
      const max = parseFee(cell(r, cc, 'maxFee'));
      if (cc.standardFee && str(cell(r, cc, 'standardFee')) && (std === null || std <= 0)) P('V7', cs.name, rowNo, `${id || 'Row ' + rowNo} has a standard fee that is not a positive number.`, 'Enter the fee as a positive number of rupees.');
      if (cc.maxFee && str(cell(r, cc, 'maxFee')) && (max === null || max <= 0)) P('V7', cs.name, rowNo, `${id || 'Row ' + rowNo} has a maximum fee that is not a positive number.`, 'Enter the maximum as a positive number of rupees.');
      if (std !== null && max !== null && std > 0 && max > 0 && std > max) P('V7', cs.name, rowNo, `${id || 'Row ' + rowNo}: standard fee ${std} is higher than the maximum ${max}.`, 'The standard fee must not exceed the maximum approved fee.');
      const parsed: ParsedCreator = { creatorId: id, name, email, niche: str(cell(r, cc, 'niche')), standardFee: std ?? 0, maxFee: max ?? 0 };
      if (id && !creatorRows.has(id.toLowerCase())) creatorRows.set(id.toLowerCase(), { row: rowNo, c: parsed });
      creators.push(parsed);
    });
  }

  // ---- Invitations sheet ----
  const managerEmails = new Set<string>();
  if (is) {
    const seen = new Map<string, number>();
    is.rows.forEach((r, i) => {
      const rowNo = i + 2;
      const code = str(cell(r, ic, 'inviteId'));
      const cid = str(cell(r, ic, 'creatorId'));
      const mgr = str(cell(r, ic, 'managerEmail'));
      const label = code || `Row ${rowNo}`;
      for (const k of ['inviteId', 'creatorId', 'campaign', 'deliverables', 'postingDeadline']) {
        if (ic[k] && !str(cell(r, ic, k))) P('V5', is.name, rowNo, `${label} has an empty ${k}.`, `Fill in ${k} on row ${rowNo}.`);
      }
      if (code) {
        if (seen.has(code.toLowerCase())) P('V8', is.name, rowNo, `Invite ID ${code} appears twice (rows ${seen.get(code.toLowerCase())} and ${rowNo}).`, 'Give each invitation a unique ID.');
        else seen.set(code.toLowerCase(), rowNo);
      }
      // V4 manager email present, V6 well formed
      if (ic.managerEmail) {
        if (!mgr) P('V4', is.name, rowNo, `${label} has no manager email.`, 'Add the manager email for this invitation.');
        else if (!EMAIL_RE.test(mgr)) P('V6', is.name, rowNo, `${label} has a malformed manager email "${mgr}".`, 'Correct the manager email address.');
        else managerEmails.add(mgr.toLowerCase());
      }
      // V2, V3, V10
      if (cs && cid) {
        const cr = creatorRows.get(cid.toLowerCase());
        if (!cr) P('V2', is.name, rowNo, `${label} points to ${cid}, which isn't on the Creators sheet.`, `Add ${cid} to the Creators sheet or correct the creator ID on this invitation.`);
        else {
          if (!cr.c.email) P('V3', cs.name, cr.row, `${cid} ${cr.c.name} is invited (${label}) but has no email.`, `Add an email for ${cid} on the Creators sheet.`);
          else if (opts.dnc.has(cr.c.email.toLowerCase())) P('V10', is.name, rowNo, `${label}: ${cr.c.email} is on the do-not-contact list.`, `Remove ${cid} from this roster; they asked not to be contacted.`);
        }
      }
      // V9
      const dl = ic.postingDeadline ? str(cell(r, ic, 'postingDeadline')) || cell(r, ic, 'postingDeadline') : '';
      if (ic.postingDeadline && str(dl)) {
        const d = parseDate(cell(r, ic, 'postingDeadline'));
        const t0 = new Date(Date.UTC(opts.today.getUTCFullYear(), opts.today.getUTCMonth(), opts.today.getUTCDate()));
        if (!d) P('V9', is.name, rowNo, `${label} has a posting deadline that is not a valid date.`, 'Enter the posting deadline as a date, e.g. 2026-12-20.');
        else if (+d < +t0) P('V9', is.name, rowNo, `${label} has a posting deadline in the past (${d.toISOString().slice(0, 10)}).`, 'Move the posting deadline to a future date.');
      }
      invitations.push({
        inviteId: code, creatorId: cid, campaign: str(cell(r, ic, 'campaign')), product: str(cell(r, ic, 'product')) || str(cell(r, ic, 'campaign')),
        deliverables: str(cell(r, ic, 'deliverables')), postingDeadline: parseDate(cell(r, ic, 'postingDeadline'))?.toISOString() ?? '', managerEmail: mgr.toLowerCase(),
      });
    });
    if (!is.rows.length) P('V5', is.name, undefined, 'The Invitations sheet has no rows.', 'Add at least one invitation.');
  }
  // Manager emails usable for the error mail: any well-formed manager email found in the file, even if other cells failed.
  return { ok: problems.length === 0, problems, creators, invitations, managerEmails: [...managerEmails], mapping };
}
