import { getSetting, setSetting } from './settings.js';

/** All timing goes through this one injectable Clock. Offset lives in the DB so every process agrees. */
export interface Clock { now(): Promise<Date>; advance(minutes: number): Promise<void>; offsetMin(): Promise<number> }

export const dbClock: Clock = {
  async now() { return new Date(Date.now() + Number(await getSetting('clockOffsetMs', '0'))); },
  async advance(minutes) { await setSetting('clockOffsetMs', String(Number(await getSetting('clockOffsetMs', '0')) + minutes * 60_000)); },
  async offsetMin() { return Number(await getSetting('clockOffsetMs', '0')) / 60_000; },
};
export let clock: Clock = dbClock;
export const setClock = (c: Clock) => { clock = c; };
