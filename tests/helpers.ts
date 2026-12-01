import { buildApp } from '../apps/api/src/index.js';
import { buildWorkbook, validRoster, failingRoster, type RosterData } from '../scripts/fixtures-lib.js';
import { rupeeFiguresInBody } from '@glowleaf/core';

export const app = await buildApp();

export async function api(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const r = await app.inject({ method, url, payload: payload as any });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}
export async function upload(buf: Buffer, name = 'roster.xlsx') {
  const boundary = '----t' + Math.random().toString(16).slice(2);
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  const r = await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload: Buffer.concat([head, buf, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
  return JSON.parse(r.body);
}
export const reset = () => api('POST', '/api/sandbox/reset');

export async function launched(mutate?: (d: RosterData) => void) {
  await reset();
  const d = validRoster();
  mutate?.(d);
  const up = await upload(await buildWorkbook(d));
  if (!up.valid) throw new Error('fixture invalid: ' + JSON.stringify(up.problems));
  const l = await api('POST', `/api/campaigns/${up.campaignId}/launch`);
  if (l.status !== 200) throw new Error('launch failed ' + JSON.stringify(l.body));
  return up.campaignId as string;
}
export async function state(cid: string) { return (await api('GET', `/api/campaigns/${cid}/state`)).body; }
export async function inv(cid: string, code: string) { const s = await state(cid); return s.invitations.find((i: any) => i.code === code); }
export async function say(cid: string, code: string, body: string, extra: Record<string, unknown> = {}) {
  const r = await api('POST', '/api/sandbox/reply', { inviteId: code, campaignId: cid, body, ...extra });
  if (r.status !== 200) throw new Error('reply failed ' + JSON.stringify(r.body));
  return inv(cid, code);
}
export const advance = (minutes: number) => api('POST', '/api/sandbox/clock/advance', { minutes });
export const outbox = async (cid?: string) => (await api('GET', `/api/sandbox/outbox${cid ? `?campaignId=${cid}` : ''}`)).body as any[];
export const outFor = (i: any, kind?: string) => i.emails.filter((e: any) => e.direction === 'OUT' && (!kind || e.kind === kind));
export const maxFigure = (emails: any[]) => Math.max(0, ...emails.flatMap((e) => rupeeFiguresInBody(e.body)));
export { validRoster, failingRoster, buildWorkbook };
