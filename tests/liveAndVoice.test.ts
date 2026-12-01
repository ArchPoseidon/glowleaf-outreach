import { describe, it, expect } from 'vitest';
import { renderCreatorEmail, validateOpening, rupeeFiguresInBody, STOCK_OPENINGS } from '@glowleaf/core';
import { api, upload } from './helpers.js';
import { buildWorkbook, validRoster } from '../scripts/fixtures-lib.js';

describe('live email is real, and a deployment without Gmail refuses it', () => {
  it('without ALLOW_SANDBOX the global mode is Gmail and cannot be switched to sandbox; a live campaign cannot be created or launched without Gmail', async () => {
    const saved = process.env.ALLOW_SANDBOX;
    delete process.env.ALLOW_SANDBOX;
    try {
      expect((await api('GET', '/api/settings')).body).toMatchObject({ emailMode: 'gmail', sandboxAvailable: false });
      expect((await api('PUT', '/api/settings', { emailMode: 'sandbox' })).status).toBe(400);
      const wb = await buildWorkbook(validRoster());
      const b = '----m' + Date.now();
      const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="r.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`), wb, Buffer.from(`\r\n--${b}--\r\n`)]);
      const { app } = await import('./helpers.js');
      const live = await app.inject({ method: 'POST', url: '/api/campaigns/upload?mode=live', payload, headers: { 'content-type': `multipart/form-data; boundary=${b}` } });
      expect(live.statusCode).toBe(400);
      expect(JSON.parse(live.body).error).toMatch(/not connected/);
      // the default for a caller that does not choose is a test run, never real email
      const dflt = await app.inject({ method: 'POST', url: '/api/campaigns/upload', payload, headers: { 'content-type': `multipart/form-data; boundary=${b}` } });
      expect(dflt.statusCode).toBe(200);
    } finally { process.env.ALLOW_SANDBOX = saved; }
  });
});

describe('human-voice emails', () => {
  const ctx = { code: 'INV-007', creatorName: 'Riya Kapoor', product: 'Glow Serum', campaign: 'Glow Serum Launch', deliverables: '1 Reel and 2 Stories', deadline: '15 December 2026' };
  it('uses a validated opening when given one, a stock variant otherwise, and the fee only from code', () => {
    const withOpen = renderCreatorEmail('counter', { ...ctx, fee: 15000, opening: 'I appreciate you being so open about where you stand.' });
    expect(withOpen.body).toContain('Hi Riya,\n\nI appreciate you being so open about where you stand.');
    expect(rupeeFiguresInBody(withOpen.body)).toEqual([15000]);
    const stock = renderCreatorEmail('counter', { ...ctx, fee: 15000 });
    expect(STOCK_OPENINGS.counter.some((o) => stock.body.includes(o))).toBe(true);
    const hold = renderCreatorEmail('holding', { ...ctx, terms: ['exclusivity'] });
    expect(hold.body).toContain("I've passed this to the team, who will come back to you.");
    expect(hold.body).toMatch(/Warm regards,\nGlowleaf Partnerships$/);
  });
  it('rejects any opening with figures, money words, commitments, questions, emoji or a cut-off sentence', () => {
    for (const bad of ['We can do 15000 for you.', 'Fifteen thousand works for us.', 'We agree to your request and will pay it.', 'What do you think about this?',
      'I appreciate your honesty here', 'Your rate is reasonable.', 'Lovely to hear from you 😊.', 'Visit https://glowleaf.in for more.', 'x'])
      expect(validateOpening(bad, 'counter'), bad).toBeNull();
    expect(validateOpening('Hi Riya, I appreciate you sharing your thoughts on this collaboration.', 'counter')).toBe('I appreciate you sharing your thoughts on this collaboration.');
    expect(validateOpening('That is a reasonable thing to ask about.', 'holding')).toBe('That is a reasonable thing to ask about.');
    expect(validateOpening('Absolutely, we can sort that out.', 'holding')).toBeNull();
  });
  it('every stock opening passes its own validator (so the fallback is always safe)', () => {
    for (const [kind, list] of Object.entries(STOCK_OPENINGS)) for (const o of list) expect(validateOpening(o, kind), `${kind}: ${o}`).toBe(o);
  });
});

describe('price objections never close a deal', () => {
  it('a model "decline" that only complains about the fee becomes unclear; a real refusal stays a no', async () => {
    const { interpretReply } = await import('@glowleaf/core');
    const decliner = { name: 'fake', classify: async () => ({ intent: 'decline', fee_inr: null, commits_to_fee: false, out_of_brief_terms: [], term_notes: '', is_auto_reply: false, confidence: 0.9 }) };
    const state = { status: 'INVITED', standardFee: 10000, maxFee: 14000, currentOffer: 10000, pendingFee: null, agreedFee: null, counterUsed: 0, clarifyUsed: 0, reminderUsed: 0 } as any;
    const read = (t: string) => interpretReply({ rawBody: t, subject: 'Re: [INV-201] x', state, brief: '1 Reel and 2 Stories', lastEmail: '', classifier: decliner });
    for (const t of ['Honestly this fee feels too low for the amount of work involved.', 'That is a bit low for a reel and two stories.', 'This is not enough for the effort, can you do better?'])
      expect((await read(t)).decision.event.type, t).toBe('UNCLEAR');
    for (const t of ['Too low, not interested.', "Too low, I'll pass.", 'No thanks, the fee is too low for me.'])
      expect((await read(t)).decision.event.type, t).toBe('NO');
  });
});
