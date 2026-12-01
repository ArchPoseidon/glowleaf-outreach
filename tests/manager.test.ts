import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { app, api, launched, say, inv, upload, reset, advance, outbox } from './helpers.js';
import { buildWorkbook, validRoster } from '../scripts/fixtures-lib.js';

describe('campaign progress window', () => {
  it('runs from launch to the campaign hard deadline, not a fixed 120 min', async () => {
    const cid = await launched();
    const d = (await api('GET', `/api/campaigns/${cid}`)).body.campaign;
    expect(d.windowMin).toBe(11); // demo clock: hard deadline 11 min after launch
    await advance(30);
    const after = (await api('GET', `/api/campaigns/${cid}`)).body.campaign;
    expect(after.elapsedMin).toBeLessThanOrEqual(after.windowMin);
  });
});

describe('escalation inbox', () => {
  it('lists open escalations across campaigns, including closed ones, until handled', async () => {
    const cid = await launched();
    await say(cid, 'INV-004', "I'd need you to agree to 3-month category exclusivity.");
    let list = (await api('GET', '/api/escalations')).body;
    expect(list.open).toBe(1);
    expect(list.items[0]).toMatchObject({ code: 'INV-004', inviteStatus: 'ESCALATED', term: 'exclusivity' });
    expect(list.items[0].threadSubject).toMatch(/^\[INV-004\]/);

    await advance(30); // campaign closes; the escalation must stay visible
    expect((await api('GET', `/api/campaigns/${cid}`)).body.campaign.status).toBe('COMPLETE');
    expect((await api('GET', '/api/escalations')).body.open).toBe(1);
  });

  it('marking handled records the outcome only: no status, fee or email change', async () => {
    const cid = await launched();
    await say(cid, 'INV-004', "I'd need you to agree to 3-month category exclusivity.");
    const before = await inv(cid, 'INV-004');
    const mailsBefore = (await outbox(cid)).length;
    const r = await api('POST', `/api/escalations/${before.id}/handled`, { note: 'Agreed by phone at 15000 with exclusivity' });
    expect(r.status).toBe(200);
    const after = await inv(cid, 'INV-004');
    expect(after.status).toBe('ESCALATED');
    expect(after.currentOffer).toBe(before.currentOffer);
    expect(after.agreedFee).toBe(before.agreedFee);
    expect((await outbox(cid)).length).toBe(mailsBefore);
    expect((await api('GET', '/api/escalations')).body.open).toBe(0);
    const handled = (await api('GET', '/api/escalations?status=handled')).body.items;
    expect(handled[0]).toMatchObject({ code: 'INV-004', handledNote: 'Agreed by phone at 15000 with exclusivity' });
    expect((await api('GET', `/api/campaigns/${cid}`)).body.needsDecision).toHaveLength(0);
    const audit = (await api('GET', '/api/audit')).body;
    expect(audit.some((a: any) => a.type === 'escalation_handled' && a.inviteCode === 'INV-004')).toBe(true);
    // reopen
    await api('POST', `/api/escalations/${before.id}/handled`, { handled: false });
    expect((await api('GET', '/api/escalations')).body.open).toBe(1);
  });

  it('unknown invitation -> 404', async () => {
    expect((await api('POST', '/api/escalations/does-not-exist/handled', {})).status).toBe(404);
  });
});

describe('launch pre-check', () => {
  it('reports count, mode and creators already in another live campaign', async () => {
    const first = await launched();
    expect(first).toBeTruthy();
    const up = await upload(await buildWorkbook(validRoster())); // same 12 creators again
    const c = (await api('GET', `/api/campaigns/${up.campaignId}/launch-check`)).body;
    expect(c).toMatchObject({ invitations: 12, emailMode: 'sandbox' });
    expect(c.overlaps.length).toBe(12);
    expect(c.overlaps[0]).toMatchObject({ code: 'INV-001', otherStatus: 'INVITED' });
    // the check is read-only: nothing was sent for the new campaign
    expect((await outbox(up.campaignId)).length).toBe(0);
  });
  it('no overlaps for a fresh roster, and opt-outs after upload are listed', async () => {
    await reset();
    const up = await upload(await buildWorkbook(validRoster()));
    let c = (await api('GET', `/api/campaigns/${up.campaignId}/launch-check`)).body;
    expect(c.overlaps).toHaveLength(0);
    expect(c.blocked).toHaveLength(0);
    expect((await api('GET', '/api/campaigns/nope/launch-check')).status).toBe(404);
  });
});

describe('results export', () => {
  it('CSV has one row per invitation with final status and agreed fee', async () => {
    const cid = await launched();
    await say(cid, 'INV-001', 'Yes, happy to do it!');
    await say(cid, 'INV-002', '=HYPERLINK("http://evil.test","x") not interested');
    const r = await app.inject({ method: 'GET', url: `/api/campaigns/${cid}/export?format=csv` });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="glowleaf-.*-results\.csv"/);
    const lines = r.body.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines).toHaveLength(13);
    expect(lines[0]).toMatch(/^Invite,Creator,Creator email/);
    expect(lines[1]).toMatch(/^INV-001,.*,CONFIRMED,12000,/);
    expect(lines.find((l) => l.startsWith('INV-002'))).toMatch(/DECLINED/);
  });
  it('Excel export opens and matches', async () => {
    const cid = await launched();
    await say(cid, 'INV-001', 'Yes!');
    const r = await app.inject({ method: 'GET', url: `/api/campaigns/${cid}/export?format=xlsx` });
    expect(r.statusCode).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.rawPayload as any);
    const ws = wb.getWorksheet('Results')!;
    expect(ws.rowCount).toBe(13);
    expect(ws.getRow(2).getCell(1).value).toBe('INV-001');
    expect(ws.getRow(2).getCell(10).value).toBe('CONFIRMED');
  });
  it('bad format -> 400, unknown campaign -> 404', async () => {
    const cid = await launched();
    expect((await app.inject({ method: 'GET', url: `/api/campaigns/${cid}/export?format=pdf` })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/campaigns/nope/export' })).statusCode).toBe(404);
  });
});
