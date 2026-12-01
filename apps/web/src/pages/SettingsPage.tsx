import { useEffect, useState } from 'react';
import { api, Campaign, Settings, useApi } from '../api';
import { ConfirmDialog, ErrorBox, Loading } from '../ui';

type Draft = Pick<Settings, 'emailMode' | 'clockMode'>;

export default function SettingsPage() {
  const { data, error, reload } = useApi<Settings>('/api/settings');
  const { data: campaigns } = useApi<Campaign[]>('/api/campaigns');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // Start the form from the saved values; keep the user's unsaved edits across live refreshes.
  useEffect(() => { if (data && !draft) setDraft({ emailMode: data.emailMode, clockMode: data.clockMode }); }, [data]); // eslint-disable-line

  const live = (campaigns || []).filter((c) => c.status === 'LIVE');
  const dirty = !!data && !!draft && (draft.emailMode !== data.emailMode || draft.clockMode !== data.clockMode);
  const risky = !!data && !!draft && (draft.emailMode !== data.emailMode || (live.length > 0 && draft.clockMode !== data.clockMode));

  async function save() {
    if (!draft || !data) return;
    setBusy(true); setErr(null); setSaved(false);
    const patch: Partial<Draft> = {};
    if (draft.emailMode !== data.emailMode) patch.emailMode = draft.emailMode;
    if (draft.clockMode !== data.clockMode) patch.clockMode = draft.clockMode;
    try { await api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); setSaved(true); setDraft(null); reload(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); setConfirming(false); }
  }

  return (
    <>
      <h1 className="text-2xl">Settings</h1>
      {error && <ErrorBox msg={error} retry={reload} />}
      {!data && !error && <Loading />}
      {err && <div data-testid="settings-error" className="err" role="alert">{err}</div>}
      {saved && <div data-testid="settings-saved" className="card p-3 bg-[#DCEFE3] text-[#14532D]" role="status">Settings saved.</div>}
      {data && draft && (
        <form className="card p-4 max-w-xl flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!dirty) return; risky ? setConfirming(true) : save(); }}>
          {data.sandboxAvailable ? (
            <label>Email mode
            <select data-testid="setting-email-mode" className="inp" value={draft.emailMode} onChange={(e) => { setSaved(false); setDraft({ ...draft, emailMode: e.target.value as Settings['emailMode'] }); }}>
              <option value="sandbox">Sandbox (no real emails)</option>
              <option value="gmail" disabled={!data.gmailConfigured}>Gmail{data.gmailConfigured ? ' (real emails)' : ' (not configured)'}</option>
            </select></label>
          ) : (
            <div className="flex flex-col gap-1" data-testid="setting-email-live"><span>Email</span><span className="inp bg-bg">Live: every email is sent and read through Gmail{data.gmailConfigured ? '' : ' (not connected yet: set GMAIL_USER and GMAIL_APP_PASSWORD)'}</span></div>
          )}
          <label>Clock mode
            <select data-testid="setting-clock-mode" className="inp" value={draft.clockMode} onChange={(e) => { setSaved(false); setDraft({ ...draft, clockMode: e.target.value as Settings['clockMode'] }); }}>
              <option value="demo">Demo (reminder {data.timing.reminderMin} min, give up {data.timing.noResponseMin} min)</option>
              <option value="real">Real (production timings)</option>
            </select></label>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-p" data-testid="settings-save" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            {dirty && <button type="button" className="btn" onClick={() => setDraft({ emailMode: data.emailMode, clockMode: data.clockMode })}>Discard</button>}
          </div>
          <dl className="text-sm text-muted grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt>Classifier</dt><dd>{data.classifier}</dd>
            <dt>Gemini</dt><dd>{data.geminiConfigured ? 'configured' : 'not configured'}</dd>
            <dt>Gmail</dt><dd>{data.gmailConfigured ? 'configured' : 'not configured (set GMAIL_USER and GMAIL_APP_PASSWORD in .env)'}</dd>
            <dt>Hard deadline</dt><dd>{data.timing.hardDeadlineMin} min after launch</dd>
            <dt>Clock offset</dt><dd>{data.clockOffsetMin} min</dd>
          </dl>
        </form>
      )}
      <ConfirmDialog open={confirming} testId="settings-confirm" busy={busy} onCancel={() => setConfirming(false)} onConfirm={save}
        title={draft?.emailMode === 'gmail' && data?.emailMode !== 'gmail' ? 'Switch to real email?' : 'Change settings now?'}
        confirmLabel={draft?.emailMode === 'gmail' && data?.emailMode !== 'gmail' ? 'Switch to Gmail' : 'Save changes'}>
        {draft?.emailMode === 'gmail' && data?.emailMode !== 'gmail' && <p>From now on every reminder, counter-offer and summary is sent as <b>real email</b>. The sandbox simulator stops working.</p>}
        {draft?.emailMode === 'sandbox' && data?.emailMode === 'gmail' && <p>Email stops going out for real. Replies already in Gmail are no longer read.</p>}
        {live.length > 0 && <p data-testid="settings-live-warning"><b>{live.length} campaign{live.length === 1 ? ' is' : 's are'} live:</b> {live.map((c) => c.name).join(', ')}. The change applies to them straight away.</p>}
      </ConfirmDialog>
    </>
  );
}
