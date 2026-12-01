import { describe, it, expect } from 'vitest';
import { renderCreatorEmail, validateOpening, rupeeFiguresInBody, STOCK_OPENINGS } from '@glowleaf/core';
import { api, upload } from './helpers.js';
import { buildWorkbook, validRoster } from '../scripts/fixtures-lib.js';

describe('live email only (sandbox removed from the product)', () => {
  it('without ALLOW_SANDBOX the app is always in Gmail mode, cannot be switched to sandbox, and will not launch without Gmail', async () => {
    const up = await upload(await buildWorkbook(validRoster()));
    const saved = process.env.ALLOW_SANDBOX;
    delete process.env.ALLOW_SANDBOX;
    try {
      expect((await api('GET', '/api/settings')).body).toMatchObject({ emailMode: 'gmail', sandboxAvailable: false });
      expect((await api('PUT', '/api/settings', { emailMode: 'sandbox' })).status).toBe(400);
      const l = await api('POST', `/api/campaigns/${up.campaignId}/launch`);
      expect(l.status).toBe(409);
      expect(l.body.error).toMatch(/Connect Gmail/);
      expect((await api('POST', '/api/sandbox/reply', { inviteId: 'INV-001', body: 'yes' })).status).toBe(403);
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
