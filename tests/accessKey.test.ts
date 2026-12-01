import { describe, it, expect } from 'vitest';

describe('private link gate', () => {
  it('blocks the API without the key, accepts it via cookie, leaves health open', async () => {
    process.env.ACCESS_KEY = 'test-key-123456';
    const { buildApp } = await import('../apps/api/src/index.js');
    const app = await buildApp();
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/settings' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/tick' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/unlock?key=wrong' })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'GET', url: '/api/unlock?key=test-key-123456' });
    expect(ok.statusCode).toBe(200);
    const cookie = String(ok.headers['set-cookie']).split(';')[0];
    expect(String(ok.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect((await app.inject({ method: 'GET', url: '/api/settings', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/settings', headers: { 'x-access-key': 'test-key-123456' } })).statusCode).toBe(200);
    delete process.env.ACCESS_KEY;
  });
});
