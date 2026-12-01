import { describe, it, expect } from 'vitest';
import { next, initialState, type InviteState, type Status } from '@glowleaf/core';

const st = (status: Status, o: Partial<InviteState> = {}): InviteState => ({ ...initialState(12000, 15000), status, ...o });
const sends = (a: any[]) => a.filter((x) => x.type === 'SEND').map((x) => x.template);

describe('lifecycle table (section 3)', () => {
  it('PENDING + launch -> INVITED, invite at standard fee', () => {
    const t = next(initialState(12000, 15000), { type: 'LAUNCH' });
    expect(t.state.status).toBe('INVITED');
    expect(t.actions).toContainEqual({ type: 'SEND', template: 'invite', fee: 12000 });
    expect(t.actions).toContainEqual({ type: 'SCHEDULE_REMINDER' });
  });
  for (const s of ['INVITED', 'REMINDED'] as Status[]) {
    it(`${s} + clear yes -> CONFIRMED at offered fee`, () => {
      const t = next(st(s), { type: 'YES' });
      expect(t.state).toMatchObject({ status: 'CONFIRMED', agreedFee: 12000 });
      expect(sends(t.actions)).toEqual(['confirmation']);
    });
    it(`${s} + ask above standard within max (not committed) -> AWAITING_CONFIRM`, () => {
      const t = next(st(s), { type: 'ASK_FEE', amount: 14000, commits: false });
      expect(t.state).toMatchObject({ status: 'AWAITING_CONFIRM', pendingFee: 14000, currentOffer: 14000 });
      expect(sends(t.actions)).toEqual(['agreement']);
    });
    it(`${s} + ask above standard within max (committed) -> CONFIRMED`, () => {
      const t = next(st(s), { type: 'ASK_FEE', amount: 14000, commits: true });
      expect(t.state).toMatchObject({ status: 'CONFIRMED', agreedFee: 14000 });
    });
    it(`${s} + ask above max -> COUNTERED at exactly max`, () => {
      const t = next(st(s), { type: 'ASK_FEE', amount: 20000, commits: false });
      expect(t.state).toMatchObject({ status: 'COUNTERED', counterUsed: 1, currentOffer: 15000 });
      expect(t.actions).toContainEqual({ type: 'SEND', template: 'counter', fee: 15000 });
    });
  }
  it('R7: below standard and committed -> confirm at their figure', () => {
    expect(next(st('INVITED'), { type: 'ASK_FEE', amount: 9000, commits: true }).state).toMatchObject({ status: 'CONFIRMED', agreedFee: 9000 });
  });
  it('COUNTERED + accepts max -> CONFIRMED at max', () => {
    const s = next(st('INVITED'), { type: 'ASK_FEE', amount: 20000, commits: false }).state;
    expect(next(s, { type: 'YES' }).state).toMatchObject({ status: 'CONFIRMED', agreedFee: 15000 });
  });
  it('COUNTERED + still above max -> DECLINED with polite no; a second counter never happens', () => {
    const s = next(st('INVITED'), { type: 'ASK_FEE', amount: 20000, commits: false }).state;
    const t = next(s, { type: 'ASK_FEE', amount: 20000, commits: false });
    expect(t.state.status).toBe('DECLINED');
    expect(sends(t.actions)).toEqual(['polite_no']);
    expect(t.state.counterUsed).toBe(1);
  });
  it('AWAITING_CONFIRM + confirms -> CONFIRMED at agreed fee', () => {
    const s = next(st('INVITED'), { type: 'ASK_FEE', amount: 14000, commits: false }).state;
    expect(next(s, { type: 'YES' }).state).toMatchObject({ status: 'CONFIRMED', agreedFee: 14000 });
  });
  for (const s of ['INVITED', 'REMINDED', 'COUNTERED', 'AWAITING_CONFIRM'] as Status[]) {
    it(`${s} + unclear first time -> CLARIFYING`, () => {
      const t = next(st(s), { type: 'UNCLEAR' });
      expect(t.state).toMatchObject({ status: 'CLARIFYING', clarifyUsed: 1 });
      expect(sends(t.actions)).toEqual(['clarify']);
    });
    it(`${s} + out-of-brief term -> ESCALATED with holding reply and escalation`, () => {
      const t = next(st(s), { type: 'OUT_OF_BRIEF', terms: ['exclusivity'], notes: 'x' });
      expect(t.state.status).toBe('ESCALATED');
      expect(sends(t.actions)).toEqual(['holding']);
      expect(t.actions.some((a) => a.type === 'ESCALATE')).toBe(true);
    });
    it(`${s} + clear no -> DECLINED with thank-you`, () => {
      const t = next(st(s), { type: 'NO' });
      expect(t.state.status).toBe('DECLINED');
      expect(sends(t.actions)).toEqual(['thanks']);
    });
    it(`${s} + opt-out -> DECLINED, no email, DNC`, () => {
      const t = next(st(s), { type: 'OPT_OUT' });
      expect(t.state.status).toBe('DECLINED');
      expect(sends(t.actions)).toEqual([]);
      expect(t.actions).toContainEqual({ type: 'ADD_DNC' });
    });
  }
  it('CLARIFYING + still unclear -> DECLINED with short close', () => {
    const c = next(st('INVITED'), { type: 'UNCLEAR' }).state;
    const t = next(c, { type: 'UNCLEAR' });
    expect(t.state.status).toBe('DECLINED');
    expect(sends(t.actions)).toEqual(['clarify_close']);
  });
  it('INVITED + reminder wait passes -> REMINDED, one reminder, schedules no-response', () => {
    const t = next(st('INVITED'), { type: 'REMINDER_DUE' });
    expect(t.state).toMatchObject({ status: 'REMINDED', reminderUsed: 1 });
    expect(sends(t.actions)).toEqual(['reminder']);
    expect(t.actions).toContainEqual({ type: 'SCHEDULE_NO_RESPONSE' });
  });
  it('a second reminder is impossible', () => {
    expect(next(st('REMINDED'), { type: 'REMINDER_DUE' }).actions).toEqual([]);
  });
  it('REMINDED + no-response wait passes -> NO_RESPONSE, no action', () => {
    const t = next(st('REMINDED'), { type: 'NO_RESPONSE_DUE' });
    expect(t.state.status).toBe('NO_RESPONSE');
    expect(t.actions).toEqual([]);
  });
  for (const s of ['COUNTERED', 'AWAITING_CONFIRM', 'CLARIFYING'] as Status[]) {
    it(`${s} + hard deadline -> DECLINED, no email`, () => {
      const t = next(st(s), { type: 'DEADLINE' });
      expect(t.state.status).toBe('DECLINED');
      expect(t.actions).toEqual([]);
    });
  }
  for (const s of ['INVITED', 'REMINDED'] as Status[]) {
    it(`${s} + hard deadline -> NO_RESPONSE`, () => expect(next(st(s), { type: 'DEADLINE' }).state.status).toBe('NO_RESPONSE'));
  }
  for (const s of ['CONFIRMED', 'DECLINED', 'NO_RESPONSE', 'ESCALATED'] as Status[]) {
    it(`${s} + any message -> same, store only`, () => {
      for (const e of [{ type: 'MESSAGE' }, { type: 'YES' }, { type: 'OPT_OUT' }, { type: 'ASK_FEE', amount: 99999, commits: true }] as any[]) {
        const t = next(st(s), e);
        expect(t.state.status).toBe(s);
        expect(t.actions).toEqual([{ type: 'STORE_ONLY' }]);
      }
    });
    it(`${s} + timers -> nothing`, () => {
      for (const e of [{ type: 'REMINDER_DUE' }, { type: 'NO_RESPONSE_DUE' }, { type: 'DEADLINE' }] as any[]) expect(next(st(s), e).actions).toEqual([]);
    });
  }
  it('auto-reply is not a reply: no state change', () => {
    const t = next(st('INVITED'), { type: 'AUTO_REPLY' });
    expect(t.state.status).toBe('INVITED');
  });
  it('never agrees above max: fee over max can only counter or decline', () => {
    for (const status of ['INVITED', 'REMINDED', 'COUNTERED', 'AWAITING_CONFIRM', 'CLARIFYING'] as Status[]) {
      for (const commits of [true, false]) {
        const t = next(st(status, { counterUsed: status === 'COUNTERED' ? 1 : 0, currentOffer: status === 'COUNTERED' ? 15000 : 12000 }), { type: 'ASK_FEE', amount: 15001, commits });
        expect(t.state.agreedFee).toBeNull();
        for (const a of t.actions) if (a.type === 'SEND' && a.fee !== undefined) expect(a.fee).toBeLessThanOrEqual(15000);
      }
    }
  });
});
