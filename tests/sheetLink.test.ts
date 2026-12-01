import { describe, it, expect, vi, afterEach } from 'vitest';
import { sheetExportUrl, fetchSheetXlsx, SheetLinkError } from '../packages/server/src/engine/sheetLink.js';
import { api, reset } from './helpers.js';
import { buildWorkbook, validRoster, failingRoster } from '../scripts/fixtures-lib.js';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-xyz';

describe('sheetExportUrl', () => {
  it('handles edit, view, share and gid links', () => {
    for (const l of [
      `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`,
      `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`,
      `https://docs.google.com/spreadsheets/d/${ID}/view`,
      `https://docs.google.com/spreadsheets/d/${ID}`,
      `  https://docs.google.com/spreadsheets/d/${ID}/edit?gid=123#gid=123  `,
    ]) expect(sheetExportUrl(l).exportUrl).toBe(`https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`);
  });
  it('handles "Publish to web" links', () => {
    expect(sheetExportUrl(`https://docs.google.com/spreadsheets/d/e/2PACX-${ID}/pubhtml`).exportUrl).toBe(`https://docs.google.com/spreadsheets/d/e/2PACX-${ID}/pub?output=xlsx`);
  });
  it('refuses other hosts, http, and non-sheet Google links', () => {
    for (const l of ['https://example.com/roster.xlsx', `http://docs.google.com/spreadsheets/d/${ID}/edit`, `https://docs.google.com/document/d/${ID}/edit`,
      'https://docs.google.com.evil.test/spreadsheets/d/x', 'not a link', 'http://localhost:4000/api/health', 'file:///etc/passwd'])
      expect(() => sheetExportUrl(l), l).toThrow(SheetLinkError);
  });
});

const res = (status: number, body: BodyInit | null, headers: Record<string, string> = {}) => new Response(body, { status, headers });

describe('fetchSheetXlsx', () => {
  it('follows Google redirects and returns the workbook', async () => {
    const xlsx = await buildWorkbook(validRoster());
    const f = vi.fn()
      .mockResolvedValueOnce(res(307, null, { location: 'https://doc-0s-abc.googleusercontent.com/export/xyz' }))
      .mockResolvedValueOnce(res(200, new Uint8Array(xlsx)));
    const out = await fetchSheetXlsx(`https://docs.google.com/spreadsheets/d/${ID}/edit`, f as any);
    expect(out.buf.subarray(0, 2).toString()).toBe('PK');
    expect(f.mock.calls[0][0]).toBe(`https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`);
  });
  it('a private sheet (redirect to sign-in) gives the sharing fix', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(302, null, { location: 'https://accounts.google.com/ServiceLogin?continue=x' }));
    await expect(fetchSheetXlsx(`https://docs.google.com/spreadsheets/d/${ID}/edit`, f as any)).rejects.toMatchObject({ fix: expect.stringMatching(/Anyone with the link/) });
    expect(f).toHaveBeenCalledTimes(1); // never fetches the sign-in host
  });
  it('an HTML page instead of a workbook counts as not shared', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(200, '<!doctype html><title>Sign in</title>', { 'content-type': 'text/html' }));
    await expect(fetchSheetXlsx(`https://docs.google.com/spreadsheets/d/${ID}`, f as any)).rejects.toThrow(/not shared publicly/);
  });
  it('404 and redirect loops are reported plainly', async () => {
    await expect(fetchSheetXlsx(`https://docs.google.com/spreadsheets/d/${ID}`, vi.fn().mockResolvedValue(res(404, 'x')) as any)).rejects.toThrow(/not found/);
    const loop = vi.fn().mockImplementation(async () => res(302, null, { location: `https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx` }));
    await expect(fetchSheetXlsx(`https://docs.google.com/spreadsheets/d/${ID}`, loop as any)).rejects.toThrow(SheetLinkError);
  });
});

describe('POST /api/campaigns/import-url', () => {
  afterEach(() => vi.restoreAllMocks());
  it('a public sheet goes through the same checks and can be launched', async () => {
    await reset();
    const xlsx = await buildWorkbook(validRoster());
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(200, new Uint8Array(xlsx)));
    const r = await api('POST', '/api/campaigns/import-url', { url: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0` });
    expect(r.status).toBe(200);
    expect(r.body.valid).toBe(true);
    expect(r.body.preview.invitations).toHaveLength(12);
    vi.restoreAllMocks();
    expect((await api('POST', `/api/campaigns/${r.body.campaignId}/launch`)).status).toBe(200);
  });
  it('a sheet with roster problems reports them like a file upload', async () => {
    await reset();
    const xlsx = await failingRoster('V3');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(200, new Uint8Array(xlsx)));
    const r = await api('POST', '/api/campaigns/import-url', { url: `https://docs.google.com/spreadsheets/d/${ID}` });
    expect(r.status).toBe(200);
    expect(r.body.valid).toBe(false);
    expect(r.body.problems.length).toBeGreaterThan(0);
  });
  it('rejects non-Google links without fetching, and private sheets with a fix', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const bad = await api('POST', '/api/campaigns/import-url', { url: 'http://localhost:4000/api/sandbox/reset' });
    expect(bad.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    spy.mockResolvedValue(res(302, null, { location: 'https://accounts.google.com/ServiceLogin' }));
    const priv = await api('POST', '/api/campaigns/import-url', { url: `https://docs.google.com/spreadsheets/d/${ID}/edit` });
    expect(priv.status).toBe(400);
    expect(priv.body.fix).toMatch(/Anyone with the link/);
    expect((await api('POST', '/api/campaigns/import-url', {})).status).toBe(400);
  });
});
