// Starts a demo campaign against the running API and replies to a few creators; the worker does the rest.
import { buildWorkbook, validRoster } from './fixtures-lib.js';
const base = process.env.API_URL || 'http://localhost:4000';
const j = (m: string, u: string, b?: any) => fetch(base + u, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json());
await j('POST', '/api/sandbox/reset');
const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(await buildWorkbook(validRoster()))]), 'demo-roster.xlsx');
const up: any = await fetch(base + '/api/campaigns/upload', { method: 'POST', body: fd }).then((r) => r.json());
if (!up.valid) throw new Error(JSON.stringify(up.problems));
await j('POST', `/api/campaigns/${up.campaignId}/launch`);
const say = (code: string, body: string) => j('POST', '/api/sandbox/reply', { inviteId: code, campaignId: up.campaignId, body });
await say('INV-001', 'Yes, happy to do it!');
await say('INV-003', 'My rate is ₹25k for this.');
await say('INV-004', 'I would need 3-month category exclusivity.');
await say('INV-005', 'Could you do ₹15,000?');
await say('INV-009', "No thanks, I'm not available.");
console.log('Demo campaign started:', up.campaignId, '— open http://localhost:5173/campaigns/' + up.campaignId);
