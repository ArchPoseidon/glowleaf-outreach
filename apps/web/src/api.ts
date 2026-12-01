import { useCallback, useEffect, useRef, useState } from 'react';

export type Counts = { total: number; resolved: number; confirmed: number; negotiating: number; awaiting: number; escalated: number; declined: number; noResponse: number };
export type Campaign = { id: string; name: string; mode?: 'live' | 'test'; fileName: string; status: string; uploadedAt: string; launchedAt: string | null; hardDeadlineAt: string | null; summarySentAt: string | null; counts: Counts };
export type InviteRow = { id: string; code: string; creatorName: string; creatorEmail: string; niche: string; status: string; standardFee: number; maxFee: number; currentOffer: number | null; agreedFee: number | null; counterUsed: number; clarifyUsed: number; reminderUsed: number; flagged: boolean; lastEvent: string; nextStep: string; updatedAt: string };
export type Escalation = { inviteId: string; code: string; creatorName: string; term: string; notes: string; at: string; handledAt?: string | null; handledNote?: string | null };
export type EscalationItem = Escalation & { campaignId: string; campaignName: string; campaignMode?: 'live' | 'test'; campaignStatus: string; creatorEmail: string; inviteStatus: string; offerOnTable: number; maxFee: number; managerEmail: string; threadSubject: string };
export type EscalationList = { open: number; items: EscalationItem[] };
export type LaunchCheck = { campaignId: string; campaignMode?: 'live' | 'test'; status: string; invitations: number; emailMode: 'sandbox' | 'gmail'; sender: string; overlaps: { code: string; creatorName: string; creatorEmail: string; otherCampaign: string; otherCode: string; otherStatus: string }[]; blocked: { code: string; creatorName: string; creatorEmail: string }[] };
export type Activity = { id: string | number; at: string; text: string; inviteId: string | null };
export type CampaignDetail = { campaign: Campaign & { elapsedMin: number; windowMin: number }; invitations: InviteRow[]; needsDecision: Escalation[]; activity: Activity[] };
export type EmailOut = { id: string; direction: 'IN' | 'OUT'; kind: string; subject: string; body: string; from: string; to: string; at: string; status: string; messageId: string; flags: string[]; blockReason: string | null; inviteCode?: string | null };
export type ClassifierRun = { id: string; adapter: string; at: string; input: { cleanedBody: string; rawBody: string; lastEmail: unknown; offeredFee: unknown; brief: unknown }; output: unknown; decision: { event: unknown; note: string }; error: string | null };
export type InviteDetail = {
  invite: InviteRow & { product: string; deliverables: string; postingDeadline: string; managerEmail: string; campaignId: string; campaignName: string; campaignMode?: 'live' | 'test' };
  thread: EmailOut[];
  ladder: { standard: number; asked: number | null; max: number; counterUsed: number; counterLimit: number; currentOffer: number | null; agreedFee: number | null };
  ruleChecks: { ok: boolean; text: string }[];
  classifierRuns: ClassifierRun[];
  escalation: Escalation | null;
};
export type Settings = { emailMode: 'sandbox' | 'gmail'; sandboxAvailable?: boolean; defaultCampaignMode?: 'live' | 'test'; testCampaignsEnabled?: boolean; clockMode: 'demo' | 'real'; classifier: string; gmailConfigured: boolean; geminiConfigured: boolean; timing: { reminderMin: number; noResponseMin: number; hardDeadlineMin: number }; clockOffsetMin: number; now: string };
export type Problem = { check: string; sheet?: string; row?: number; message: string; fix: string };
export type PreviewInvite = { code: string; creatorName: string; creatorEmail: string; product: string; standardFee: number; maxFee: number; deliverables: string; postingDeadline: string; managerEmail: string };
export type Validation = { campaignId: string; valid: boolean; problems: Problem[]; managersEmailed: string[]; preview?: { invitations: PreviewInvite[]; sampleEmail: { subject: string; body: string; to: string } } };

export const inr = (n: number | null | undefined) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN'));
export const fmtClock = (s: string) => { try { return new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); } catch { return s; } };
export const fmtDate = (s: string) => { try { return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return s; } };
export const fmtTime = (s: string) => { try { return new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return s; } };

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  let body: any = null;
  try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
  return body as T;
}
export const post = <T = any>(path: string, data?: unknown) =>
  api<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) });

// ---- shared live-update channel: one EventSource, fallback to 5s polling ----
const subs = new Set<() => void>();
let es: EventSource | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
const notify = () => subs.forEach((f) => f());
function startPolling() { if (!pollTimer) pollTimer = setInterval(notify, 5000); }
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
function ensureChannel() {
  if (es || typeof EventSource === 'undefined') { if (typeof EventSource === 'undefined') startPolling(); return; }
  es = new EventSource('/api/events');
  es.addEventListener('change', notify);
  es.onopen = () => stopPolling();
  es.onerror = () => { // streaming unavailable (e.g. serverless host): poll, and try the stream again later
    startPolling(); es?.close(); es = null;
    setTimeout(() => { if (subs.size) ensureChannel(); }, 30000);
  };
}
function release() {
  if (subs.size === 0) { es?.close(); es = null; stopPolling(); }
}

/** Fetch `path` and refetch on every server `change` event (or 5s poll fallback). */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const cur = useRef(path);
  cur.current = path;
  const load = useCallback(async () => {
    if (!cur.current) return;
    try { const d = await api<T>(cur.current); if (cur.current === path) { setData(d); setError(null); } }
    catch (e: any) { setError(e.message || 'Failed to load'); }
    finally { setLoading(false); }
  }, [path]);
  useEffect(() => { setLoading(true); setData(null); load(); }, [load]);
  useEffect(() => {
    subs.add(load); ensureChannel();
    return () => { subs.delete(load); release(); };
  }, [load]);
  return { data, error, loading, reload: load };
}

/** While the dashboard is open, nudge the server to check mail and timers every few seconds. Harmless if a worker is also running. */
export function useTicker(everyMs = 5000) {
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') fetch('/api/tick', { method: 'POST' }).catch(() => undefined); }, everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
}
