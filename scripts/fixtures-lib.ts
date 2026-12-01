import ExcelJS from 'exceljs';

export interface RosterData {
  sheetNames: [string, string];
  creators: Record<string, unknown>[];
  invitations: Record<string, unknown>[];
}
const CH = ['creator ID', 'name', 'email', 'niche', 'standard fee (₹)', 'maximum approved fee (₹)'];
const IH = ['invite ID', 'creator ID', 'campaign', 'product', 'deliverables', 'posting deadline', 'manager email'];

const NAMES = ['Aanya Mehta', 'Rohan Iyer', 'Sana Qureshi', 'Kabir Nair', 'Meera Pillai', 'Ishaan Kapoor', 'Diya Sharma', 'Arjun Rao', 'Tara Menon', 'Nikhil Bose', 'Priya Das', 'Zoya Khan'];
const NICHES = ['Skincare', "Men's grooming", 'Beauty', 'Lifestyle', 'Skincare', 'Fitness', 'Beauty', 'Wellness', 'Skincare', 'Lifestyle', 'Wellness', 'Beauty'];
const FEES: [number, number][] = [[12000, 15000], [10000, 12000], [15000, 18000], [9000, 11000], [14000, 16000], [8000, 10000], [11000, 13000], [10000, 12000], [13000, 15000], [9500, 11000], [10500, 12500], [12000, 14000]];

export function futureDate(days = 45): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

export function validRoster(): RosterData {
  const pad = (n: number, w = 3) => String(n).padStart(w, '0');
  const creators = NAMES.map((name, i) => ({
    'creator ID': `CR-${pad(i + 1)}`, name, email: `creator${pad(i + 1)}@creatormail.test`, niche: NICHES[i], 'standard fee (₹)': FEES[i][0], 'maximum approved fee (₹)': FEES[i][1],
  }));
  const invitations = NAMES.map((_, i) => ({
    'invite ID': `INV-${pad(i + 1)}`, 'creator ID': `CR-${pad(i + 1)}`, campaign: 'March serum launch', product: 'Vitamin C Glow Serum',
    deliverables: i === 6 ? '1 reel + 2 stories, with 3-month category exclusivity' : i === 7 ? '1 reel + 2 stories' : '1 reel + 2 stories',
    'posting deadline': futureDate(), 'manager email': 'priya@glowleaf.in',
  }));
  return { sheetNames: ['Creators', 'Invitations'], creators, invitations };
}

export async function buildWorkbook(d: RosterData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const add = (name: string, headers: string[], rows: Record<string, unknown>[]) => {
    if (!name) return;
    const ws = wb.addWorksheet(name);
    ws.addRow(headers);
    for (const r of rows) ws.addRow(headers.map((h) => r[h] ?? ''));
  };
  add(d.sheetNames[0], CH, d.creators);
  add(d.sheetNames[1], IH, d.invitations);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** One failing roster per check V1..V10. Each starts from the valid roster and breaks exactly one thing. */
export const FAILING: Record<string, (d: RosterData) => void> = {
  V1: (d) => { d.sheetNames = ['Creators', '']; },
  V2: (d) => { d.invitations[6]['creator ID'] = 'CR-019'; },
  V3: (d) => { d.creators[3].email = ''; },
  V4: (d) => { d.invitations[10]['manager email'] = ''; },
  V5: (d) => { d.invitations[2].deliverables = ''; },
  V6: (d) => { d.creators[1].email = 'not-an-email'; },
  V7: (d) => { d.creators[4]['standard fee (₹)'] = 20000; },
  V8: (d) => { d.invitations[5]['invite ID'] = 'INV-001'; },
  V9: (d) => { d.invitations[8]['posting deadline'] = '2020-01-15'; },
  V10: (d) => { d.creators[9].email = 'blocked@creatormail.test'; },
};

export async function failingRoster(check: string): Promise<Buffer> {
  const d = validRoster();
  FAILING[check](d);
  return buildWorkbook(d);
}
