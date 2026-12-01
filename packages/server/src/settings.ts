import { env } from './env.js';
import { prisma } from './db.js';

export type EmailMode = 'sandbox' | 'gmail';
export type ClockMode = 'demo' | 'real';
export const TIMING = {
  real: { reminderMin: 40, noResponseMin: 40, hardDeadlineMin: 110 },
  demo: { reminderMin: 4, noResponseMin: 4, hardDeadlineMin: 11 },
} as const;

export async function getSetting(key: string, fallback = ''): Promise<string> {
  const r = await prisma.setting.findUnique({ where: { key } });
  return r?.value ?? fallback;
}
export async function setSetting(key: string, value: string) {
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}
/** The app always sends real email through Gmail. The in-app sandbox exists only as a test double, enabled with ALLOW_SANDBOX=1 (automated tests, local harnesses). */
export const sandboxAllowed = () => env('ALLOW_SANDBOX') === '1';
export async function emailMode(): Promise<EmailMode> {
  if (!sandboxAllowed()) return 'gmail';
  return (await getSetting('emailMode', env('EMAIL_MODE', 'sandbox'))) === 'gmail' ? 'gmail' : 'sandbox';
}
export type CampaignMode = 'live' | 'test';
/** Test campaigns (nothing is sent, replies are simulated through the test API) can be turned off for a locked-down deployment with TEST_CAMPAIGNS=off. */
export const testCampaignsEnabled = () => env('TEST_CAMPAIGNS', 'on') !== 'off';
/** The mode a campaign gets when the caller does not say: a test run, on every deployment, unless DEFAULT_CAMPAIGN_MODE=live. A script that forgets the flag can never send real email. */
export async function defaultCampaignMode(): Promise<CampaignMode> {
  return env('DEFAULT_CAMPAIGN_MODE', 'test') === 'live' ? 'live' : 'test';
}
export async function clockMode(): Promise<ClockMode> {
  return (await getSetting('clockMode', env('CLOCK_MODE', 'demo'))) === 'real' ? 'real' : 'demo';
}
export async function timing() { return TIMING[await clockMode()]; }
export const gmailConfigured = () => !!(env('GMAIL_USER') && env('GMAIL_APP_PASSWORD'));
export const geminiConfigured = () => !!(env('GEMINI_API_KEY') && env('GEMINI_MODEL', 'gemini-3.8-flash'));
export function classifierName(): 'stub' | 'gemini' {
  const c = env('CLASSIFIER', 'auto');
  if (c === 'stub') return 'stub';
  if (c === 'gemini') return 'gemini';
  return geminiConfigured() ? 'gemini' : 'stub';
}
