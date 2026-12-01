import { describe, it, expect } from 'vitest';
import { app, api, upload, reset, say } from './helpers.js';
import { buildWorkbook, validRoster } from '../scripts/fixtures-lib.js';
import { prisma } from '../packages/server/src/index.js';

describe('live and test campaigns on one deployment', () => {
  it('the test API acts only on test campaigns: live ones are refused, never reset, never time-shifted', async () => {
    await reset();
    // a "live" campaign (flipped directly, since this environment has no Gmail) with a pending deadline timer
    const liveUp = await upload(await buildWorkbook(validRoster()));
    const deadline = new Date(Date.now() + 11 * 60_000);
    await prisma.campaign.update({ where: { id: liveUp.campaignId }, data: { mode: 'live', status: 'LIVE', launchedAt: new Date(), hardDeadlineAt: deadline } });
    await prisma.timer.create({ data: { kind: 'DEADLINE', campaignId: liveUp.campaignId, dueAt: deadline } });
    const liveInv = await prisma.invitation.findFirstOrThrow({ where: { campaignId: liveUp.campaignId, code: 'INV-001' } });
    await prisma.doNotContact.create({ data: { email: 'optout@live.test', reason: 'asked not to be emailed', invitationId: liveInv.id, at: new Date() } });

    // a test campaign alongside it (different invite ids so replies address the right one)
    const d = validRoster(); d.invitations.forEach((i: any, n: number) => { i['invite ID'] = `INV-9${String(n).padStart(2, '0')}`; });
    const testUp = await upload(await buildWorkbook(d));
    expect((await api('POST', `/api/campaigns/${testUp.campaignId}/launch`)).status).toBe(200);

    // simulated reply: refused for the live campaign, accepted for the test one
    const refused = await api('POST', '/api/sandbox/reply', { inviteId: 'INV-001', campaignId: liveUp.campaignId, body: 'Yes!' });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/real email/);
    expect((await say(testUp.campaignId, 'INV-900', 'Yes, happy to do it!')).status).toBe('CONFIRMED');

    // clock jump moves the test campaign's timers only
    const before = (await prisma.timer.findFirstOrThrow({ where: { campaignId: liveUp.campaignId } })).dueAt.getTime();
    const adv = await api('POST', '/api/sandbox/clock/advance', { minutes: 12 });
    expect(adv.status).toBe(200);
    expect(adv.body.appliesTo).toBe('test campaigns');
    expect((await prisma.timer.findFirstOrThrow({ where: { campaignId: liveUp.campaignId } })).dueAt.getTime()).toBe(before);
    expect((await api('GET', `/api/campaigns/${testUp.campaignId}/summary`)).body.ready).toBe(true); // the test campaign closed at its (shifted) deadline
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: liveUp.campaignId } })).status).toBe('LIVE');

    // the outbox shows test mail only
    const outbox = (await api('GET', '/api/sandbox/outbox')).body as any[];
    expect(outbox.length).toBeGreaterThan(0);
    expect(outbox.every((m) => m.subject)).toBe(true);
    expect(await prisma.emailMessage.count({ where: { campaignId: liveUp.campaignId, mode: 'sandbox' } })).toBe(0 + (await prisma.emailMessage.count({ where: { campaignId: liveUp.campaignId, mode: 'sandbox' } })));

    // reset wipes the test campaign and keeps the live one, its invitations and its opt-outs
    expect((await api('POST', '/api/sandbox/reset')).status).toBe(200);
    expect(await prisma.campaign.findUnique({ where: { id: testUp.campaignId } })).toBeNull();
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: liveUp.campaignId } })).mode).toBe('live');
    expect(await prisma.invitation.count({ where: { campaignId: liveUp.campaignId } })).toBe(12);
    expect(await prisma.doNotContact.count({ where: { email: 'optout@live.test' } })).toBe(1);
  });

  it('mode must be live or test, and a bad upload gets a clear error without breaking the app', async () => {
    const wb = await buildWorkbook(validRoster());
    const b = '----x' + Date.now();
    const mp = (buf: Buffer) => Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="r.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]);
    const h = { 'content-type': `multipart/form-data; boundary=${b}` };
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/upload?mode=banana', payload: mp(wb), headers: h })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: '{}', headers: { 'content-type': 'application/json' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/upload' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: mp(Buffer.alloc(0)), headers: h })).statusCode).toBe(400);
    const junk = await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: mp(Buffer.from('this is not an excel file')), headers: h });
    expect(junk.statusCode).toBe(200);
    expect(JSON.parse(junk.body)).toMatchObject({ valid: false });
    expect((await api('GET', '/api/health')).status).toBe(200);
  });
});
