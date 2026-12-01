import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { parseFee, parseDate, validateRoster, interpretReply } from '@glowleaf/core';
import { app, api, upload, reset, say, launched } from './helpers.js';
import { buildWorkbook, validRoster } from '../scripts/fixtures-lib.js';

describe('messy roster values', () => {
  it('fees: every common way an Indian sheet writes money', () => {
    for (const [v, n] of [[12000, 12000], ['12,000', 12000], ['₹12,000', 12000], ['Rs. 12000/-', 12000], ['INR 12000 only', 12000], ['12k', 12000], ['1.2 lakh', 120000], ['10,000.00', 10000], [' 9500 ', 9500]] as const)
      expect(parseFee(v), String(v)).toBe(n);
    for (const bad of ['', 'abc', '-500', '12 000 000 000x', null]) expect(parseFee(bad as any), String(bad)).toBeNull();
  });
  it('dates: ISO, dd/mm/yyyy, dd-mm-yyyy, text months, Excel serials, real dates; nonsense is rejected', () => {
    const y = (d: Date | null) => d?.toISOString().slice(0, 10);
    expect(y(parseDate('2027-01-15'))).toBe('2027-01-15');
    expect(y(parseDate('15/01/2027'))).toBe('2027-01-15');
    expect(y(parseDate('15-01-2027'))).toBe('2027-01-15');
    expect(y(parseDate('15 Jan 2027'))).toBe('2027-01-15');
    expect(y(parseDate(46037))).toBe('2026-01-15'.replace('2026', '2026')); // Excel serial
    expect(y(parseDate(new Date('2027-01-15T00:00:00Z')))).toBe('2027-01-15');
    for (const bad of ['31/02/2027', 'someday', '', '2027-13-40']) expect(parseDate(bad), bad).toBeNull();
  });
});

describe('roster edge cases through the API', () => {
  const mk = async (mutate: (d: any) => void) => { const d = validRoster(); mutate(d); return upload(await buildWorkbook(d)); };
  it('two creators with the same email are rejected with a plain fix (and neither campaign launches)', async () => {
    await reset();
    const r = await mk((d) => { d.creators[1].email = d.creators[0].email.toUpperCase(); });
    expect(r.valid).toBe(false);
    expect(r.problems.some((p: any) => p.check === 'V8' && /same email/.test(p.message))).toBe(true);
    expect((await api('POST', `/api/campaigns/${r.campaignId}/launch`)).status).toBe(409);
  });
  it('fees as text, dates as dd/mm/yyyy, messy spacing and upper-case emails all load and launch', async () => {
    await reset();
    const r = await mk((d) => {
      d.creators[0]['standard fee (₹)'] = 'Rs. 12,000/-'; d.creators[0]['maximum approved fee (₹)'] = '15k';
      d.creators[1].email = `  ${d.creators[1].email.toUpperCase()} `;
      const dt = new Date(Date.now() + 40 * 86400000); d.invitations[0]['posting deadline'] = `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${dt.getUTCFullYear()}`;
    });
    expect(r.valid, JSON.stringify(r.problems)).toBe(true);
    expect((await api('POST', `/api/campaigns/${r.campaignId}/launch`)).status).toBe(200);
  });
  it('a workbook with blank rows, extra columns and reordered columns still works', async () => {
    await reset();
    const wb = new ExcelJS.Workbook();
    const c = wb.addWorksheet('creators'); c.addRow(['Notes', 'EMAIL', 'Max Fee', 'standard_fee', 'Name', 'Creator ID', 'niche']);
    c.addRow(['vip', 'a@edge.test', 15000, 12000, 'Asha', 'X1', 'Skincare']); c.addRow([]); c.addRow([]);
    const i = wb.addWorksheet('INVITATIONS'); i.addRow(['manager email', 'Deliverables', 'Post_Deadline', 'campaign', 'Creator_ID', 'invite id', 'internal']);
    i.addRow(['boss@edge.test', '1 reel', new Date(Date.now() + 30 * 86400000), 'Edge Test', 'x1', 'INV-501', 'x']); i.addRow([]);
    const up = await upload(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(up.valid, JSON.stringify(up.problems)).toBe(true);
    expect(up.preview.invitations).toHaveLength(1);
  });
});

describe('odd replies never crash the app', () => {
  it('empty and whitespace replies are stored and ignored; a 200 KB reply is read; emoji and Hindi work; bad clock input is refused', async () => {
    const cid = await launched();
    const before = (await say(cid, 'INV-001', '')).status;
    expect(before).toBe('INVITED');
    expect((await say(cid, 'INV-001', '   \n\n   ')).status).toBe('INVITED');
    expect((await say(cid, 'INV-002', 'ok '.repeat(70000))).status).toMatch(/CONFIRMED|CLARIFYING|INVITED/);
    expect((await say(cid, 'INV-003', '👍')).status).toBeTruthy();
    expect((await say(cid, 'INV-004', 'हाँ, मैं तैयार हूँ')).status).toBeTruthy();
    for (const minutes of [-5, 'abc', 1e12, null, {}]) expect((await api('POST', '/api/sandbox/clock/advance', { minutes })).status, String(minutes)).toBe(400);
    expect((await api('POST', '/api/sandbox/reply', { inviteId: 'NOPE-1', body: 'hi' })).status).toBe(404);
    expect((await api('POST', '/api/sandbox/reply', { body: 'hi' })).status).toBe(400);
    expect((await api('POST', '/api/sandbox/reply', { inviteId: 'INV-001', body: 12345 })).status).toBe(400);
    expect((await api('POST', '/api/campaigns/does-not-exist/launch')).status).toBe(404);
    expect((await api('GET', '/api/health')).status).toBe(200);
  });
  it('interpretReply: an empty reply is an ignored message, not a clarification', async () => {
    const { stubClassifier } = await import('@glowleaf/core');
    const state = { status: 'INVITED', standardFee: 10000, maxFee: 14000, currentOffer: 10000, pendingFee: null, agreedFee: null, counterUsed: 0, clarifyUsed: 0, reminderUsed: 0 } as any;
    const r = await interpretReply({ rawBody: '> quoted only\n> more quoted', subject: 'Re: x', state, brief: 'b', lastEmail: '', classifier: stubClassifier });
    expect(r.decision.event.type).toBe('AUTO_REPLY');
  });
});
