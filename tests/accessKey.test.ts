import { describe, it, expect } from 'vitest';

describe('owner and public-visitor tiers', () => {
  it('visitors can look around and use the sandbox, but nothing that could send real email or change shared state', async () => {
    process.env.ACCESS_KEY = 'test-key-123456';
    const { buildApp } = await import('../apps/api/src/index.js');
    const { setSetting } = await import('../packages/server/src/index.js');
    const { buildWorkbook, validRoster } = await import('../scripts/fixtures-lib.js');
    const app = await buildApp();
    const j = (r: any) => (r.body ? JSON.parse(r.body) : null);

    await setSetting('emailMode', 'sandbox');
    // owner cookie
    const unlock = await app.inject({ method: 'GET', url: '/api/unlock?key=test-key-123456' });
    expect(unlock.statusCode).toBe(200);
    expect(String(unlock.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect((await app.inject({ method: 'GET', url: '/api/unlock?key=wrong' })).statusCode).toBe(401);
    const owner = { cookie: String(unlock.headers['set-cookie']).split(';')[0] };

    expect(j(await app.inject({ method: 'GET', url: '/api/whoami' }))).toMatchObject({ owner: false, publicDemo: true });
    expect(j(await app.inject({ method: 'GET', url: '/api/whoami', headers: owner }))).toMatchObject({ owner: true });

    // visitor: read-only things work
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/settings' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/campaigns' })).statusCode).toBe(200);
    // visitor: owner-only things are refused
    expect((await app.inject({ method: 'PUT', url: '/api/settings', payload: { emailMode: 'gmail' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/sandbox/reset' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/sandbox/clock/advance', payload: { minutes: 5 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/campaigns/x/export?format=csv' })).statusCode).toBe(403);

    // visitor can upload and launch in SANDBOX mode, and sees masked emails
    const b = '----v' + Date.now();
    const wb = await buildWorkbook(validRoster());
    const up = await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="r.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`), wb, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } });
    expect(up.statusCode).toBe(200);
    const body = up.body;
    expect(body).not.toMatch(/creator001@creatormail\.test/);
    expect(body).toMatch(/c\*\*\*@creatormail\.test/);
    const cid = JSON.parse(body).campaignId;
    expect((await app.inject({ method: 'POST', url: `/api/campaigns/${cid}/launch` })).statusCode).toBe(200);
    // the owner sees real addresses
    const ownerState = await app.inject({ method: 'GET', url: `/api/campaigns/${cid}/state`, headers: owner });
    expect(ownerState.body).toMatch(/creator001@creatormail\.test/);
    const visitorState = await app.inject({ method: 'GET', url: `/api/campaigns/${cid}/state` });
    expect(visitorState.body).not.toMatch(/creator001@creatormail\.test/);

    // once live Gmail mode is on, visitors cannot write at all (so nobody can use the Gmail account as a relay)
    await setSetting('emailMode', 'gmail');
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="r.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`), wb, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/campaigns/${cid}/launch` })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/campaigns/import-url', payload: { url: 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/campaigns' })).statusCode).toBe(200);
    await setSetting('emailMode', 'sandbox');
    delete process.env.ACCESS_KEY;
  });
});
