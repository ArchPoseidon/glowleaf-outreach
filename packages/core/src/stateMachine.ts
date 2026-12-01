// Pure lifecycle state machine. Code decides every fee and status; no model is involved here.
export type Status =
  | 'PENDING' | 'INVITED' | 'REMINDED' | 'AWAITING_CONFIRM' | 'COUNTERED' | 'CLARIFYING'
  | 'CONFIRMED' | 'DECLINED' | 'NO_RESPONSE' | 'ESCALATED';

export const CLOSING: Status[] = ['CONFIRMED', 'DECLINED', 'NO_RESPONSE', 'ESCALATED'];
export const OPEN: Status[] = ['INVITED', 'REMINDED', 'AWAITING_CONFIRM', 'COUNTERED', 'CLARIFYING'];
export const isClosed = (s: string) => (CLOSING as string[]).includes(s);

export interface InviteState {
  status: Status;
  standardFee: number;
  maxFee: number;
  currentOffer: number; // last fee we stated to the creator
  pendingFee: number | null;
  agreedFee: number | null;
  counterUsed: number;
  clarifyUsed: number;
  reminderUsed: number;
}

export type InviteEvent =
  | { type: 'LAUNCH' }
  | { type: 'YES' }
  | { type: 'ASK_FEE'; amount: number; commits: boolean }
  | { type: 'UNCLEAR' }
  | { type: 'OUT_OF_BRIEF'; terms: string[]; notes?: string }
  | { type: 'NO' }
  | { type: 'OPT_OUT' }
  | { type: 'REMINDER_DUE' }
  | { type: 'NO_RESPONSE_DUE' }
  | { type: 'DEADLINE' }
  | { type: 'AUTO_REPLY' }
  | { type: 'MESSAGE' };

export type Template =
  | 'invite' | 'confirmation' | 'agreement' | 'counter' | 'polite_no'
  | 'clarify' | 'clarify_close' | 'holding' | 'thanks' | 'reminder';

export type Action =
  | { type: 'SEND'; template: Template; fee?: number }
  | { type: 'ESCALATE'; terms: string[]; notes: string }
  | { type: 'ADD_DNC' }
  | { type: 'SCHEDULE_REMINDER' }
  | { type: 'SCHEDULE_NO_RESPONSE' }
  | { type: 'STORE_ONLY' };

export interface Transition { state: InviteState; actions: Action[] }

export function initialState(standardFee: number, maxFee: number): InviteState {
  return { status: 'PENDING', standardFee, maxFee, currentOffer: standardFee, pendingFee: null, agreedFee: null, counterUsed: 0, clarifyUsed: 0, reminderUsed: 0 };
}

const same = (s: InviteState, actions: Action[] = []): Transition => ({ state: s, actions });

export function next(s: InviteState, e: InviteEvent): Transition {
  // Closing statuses: store messages, never act.
  if (isClosed(s.status)) {
    const isMsg = !['REMINDER_DUE', 'NO_RESPONSE_DUE', 'DEADLINE', 'LAUNCH'].includes(e.type);
    return same(s, isMsg ? [{ type: 'STORE_ONLY' }] : []);
  }
  if (s.status === 'PENDING') {
    if (e.type !== 'LAUNCH') return same(s);
    return { state: { ...s, status: 'INVITED', currentOffer: s.standardFee }, actions: [{ type: 'SEND', template: 'invite', fee: s.standardFee }, { type: 'SCHEDULE_REMINDER' }] };
  }
  // From here: open states INVITED, REMINDED, AWAITING_CONFIRM, COUNTERED, CLARIFYING.
  switch (e.type) {
    case 'LAUNCH':
    case 'MESSAGE':
      return same(s);
    case 'AUTO_REPLY':
      return same(s, [{ type: 'STORE_ONLY' }]);
    case 'YES':
      return { state: { ...s, status: 'CONFIRMED', agreedFee: s.currentOffer, pendingFee: null }, actions: [{ type: 'SEND', template: 'confirmation', fee: s.currentOffer }] };
    case 'ASK_FEE': {
      if (e.amount > s.maxFee) {
        if (s.counterUsed === 0) {
          return { state: { ...s, status: 'COUNTERED', counterUsed: 1, currentOffer: s.maxFee, pendingFee: null }, actions: [{ type: 'SEND', template: 'counter', fee: s.maxFee }] };
        }
        return { state: { ...s, status: 'DECLINED' }, actions: [{ type: 'SEND', template: 'polite_no' }] };
      }
      if (e.commits) {
        return { state: { ...s, status: 'CONFIRMED', agreedFee: e.amount, currentOffer: e.amount, pendingFee: null }, actions: [{ type: 'SEND', template: 'confirmation', fee: e.amount }] };
      }
      return { state: { ...s, status: 'AWAITING_CONFIRM', pendingFee: e.amount, currentOffer: e.amount }, actions: [{ type: 'SEND', template: 'agreement', fee: e.amount }] };
    }
    case 'UNCLEAR':
      if (s.clarifyUsed >= 1) return { state: { ...s, status: 'DECLINED' }, actions: [{ type: 'SEND', template: 'clarify_close' }] };
      return { state: { ...s, status: 'CLARIFYING', clarifyUsed: 1 }, actions: [{ type: 'SEND', template: 'clarify', fee: s.currentOffer }] };
    case 'OUT_OF_BRIEF':
      return { state: { ...s, status: 'ESCALATED' }, actions: [{ type: 'SEND', template: 'holding' }, { type: 'ESCALATE', terms: e.terms, notes: e.notes ?? '' }] };
    case 'NO':
      return { state: { ...s, status: 'DECLINED' }, actions: [{ type: 'SEND', template: 'thanks' }] };
    case 'OPT_OUT':
      return { state: { ...s, status: 'DECLINED' }, actions: [{ type: 'ADD_DNC' }] };
    case 'REMINDER_DUE':
      if (s.status !== 'INVITED') return same(s);
      return { state: { ...s, status: 'REMINDED', reminderUsed: 1 }, actions: [{ type: 'SEND', template: 'reminder', fee: s.currentOffer }, { type: 'SCHEDULE_NO_RESPONSE' }] };
    case 'NO_RESPONSE_DUE':
      if (s.status !== 'REMINDED') return same(s);
      return { state: { ...s, status: 'NO_RESPONSE' }, actions: [] };
    case 'DEADLINE':
      if (s.status === 'INVITED' || s.status === 'REMINDED') return { state: { ...s, status: 'NO_RESPONSE' }, actions: [] };
      return { state: { ...s, status: 'DECLINED' }, actions: [] };
  }
}
