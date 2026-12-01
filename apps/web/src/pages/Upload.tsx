import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, inr, LaunchCheck, post, Settings, useApi, Validation } from '../api';
import { ConfirmDialog, ErrorBox, Loading } from '../ui';

export default function Upload() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const cid = sp.get('campaignId');
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [link, setLink] = useState('');
  const [errFix, setErrFix] = useState<string | null>(null);
  const { data: appSettings } = useApi<Settings>('/api/settings');
  const [modeChoice, setModeChoice] = useState<'live' | 'test'>('live');
  const testOk = appSettings?.testCampaignsEnabled !== false;
  const liveOk = appSettings?.gmailConfigured !== false;
  const runMode: 'live' | 'test' = !liveOk ? 'test' : modeChoice;
  const [check, setCheck] = useState<LaunchCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState<Validation | null>(null);

  useEffect(() => {
    if (cid && !v) api<Validation>(`/api/campaigns/${cid}/validation`).then(setV).catch((e) => setErr(e.message));
  }, [cid]); // eslint-disable-line

  async function submit() {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const fd = new FormData(); fd.append('file', file);
      const res = await fetch(`/api/campaigns/upload?mode=${runMode}`, { method: 'POST', body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok && !body.campaignId) throw new Error(body.error || `Upload failed (${res.status})`);
      setV(body as Validation); setSp({ campaignId: body.campaignId });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function importLink() {
    if (!link.trim()) return;
    setBusy(true); setErr(null); setErrFix(null);
    try {
      const res = await fetch('/api/campaigns/import-url', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: link.trim(), mode: runMode }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok && !body.campaignId) { setErrFix(body.fix || null); throw new Error(body.error || `Import failed (${res.status})`); }
      setV(body as Validation); setSp({ campaignId: body.campaignId });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  // Step 1: read-only pre-check, shown in a confirm dialog. Step 2: launch only after the manager confirms.
  async function askLaunch() {
    if (!v) return;
    setBusy(true); setErr(null);
    try { setCheck(await api<LaunchCheck>(`/api/campaigns/${v.campaignId}/launch-check`)); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function launch() {
    if (!v) return;
    setBusy(true); setErr(null);
    try { await post(`/api/campaigns/${v.campaignId}/launch`); setCheck(null); nav(`/campaigns/${v.campaignId}`); }
    catch (e: any) { setCheck(null); setErr(e.message); } finally { setBusy(false); }
  }
  function reset() { setV(null); setFile(null); setLink(''); setErr(null); setErrFix(null); setSp({}); }

  const step = !v ? 1 : v.valid ? 3 : 2;
  const steps = ['Upload', 'Validate', 'Review & launch'];
  return (
    <>
      <h1 className="text-2xl">New upload</h1>
      <div className="flex flex-wrap gap-2" data-testid="wizard-steps">
        {steps.map((s, i) => (
          <span key={s} className={`px-3.5 py-2 rounded-lg font-medium ${i + 1 < step ? 'bg-[#E3F0E8] text-[#14532D]' : i + 1 === step ? 'bg-brand text-white' : 'bg-white text-muted border border-line'}`}>
            {i + 1} · {s}{i + 1 < step ? ' ✓' : ''}
          </span>
        ))}
      </div>
      {err && <ErrorBox msg={errFix ? `${err} ${errFix}` : err} />}
      {cid && !v && !err && <Loading />}
      {!v && !cid && (
        <div className="card p-4 flex flex-col gap-3 max-w-xl">
          {testOk && (
            <fieldset className="flex flex-col gap-1.5 border border-line rounded-lg p-3" data-testid="mode-choice">
              <legend className="px-1 text-sm font-medium">How should this campaign run?</legend>
              <label className="flex gap-2 items-start text-sm"><input type="radio" name="run-mode" value="live" checked={runMode === 'live'} disabled={!liveOk} onChange={() => setModeChoice('live')} data-testid="mode-live" /><span><b>Real email</b>: invitations are sent from the connected Gmail account and creators reply by email.{!liveOk ? ' (Gmail is not connected on this deployment.)' : ''}</span></label>
              <label className="flex gap-2 items-start text-sm"><input type="radio" name="run-mode" value="test" checked={runMode === 'test'} onChange={() => setModeChoice('test')} data-testid="mode-test" /><span><b>Test run</b>: no email leaves the app. Creator replies are simulated, so a whole campaign can be played in seconds.</span></label>
            </fieldset>
          )}
          <div role="group" aria-label="Roster source" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={mode === 'file'} data-testid="source-file" className={`btn ${mode === 'file' ? 'btn-p' : ''}`} onClick={() => { setMode('file'); setErr(null); setErrFix(null); }}>Upload a file</button>
            <button type="button" aria-pressed={mode === 'link'} data-testid="source-link" className={`btn ${mode === 'link' ? 'btn-p' : ''}`} onClick={() => { setMode('link'); setErr(null); setErrFix(null); }}>Paste a Google Sheet link</button>
          </div>
          {mode === 'file' ? (
            <>
              <label htmlFor="roster-file">Choose the creator roster (.xlsx with a Creators sheet and an Invitations sheet).</label>
              <input id="roster-file" data-testid="upload-file-input" type="file" accept=".xlsx,.xls" className="inp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              <button data-testid="upload-submit" className="btn btn-p self-start" disabled={!file || busy} onClick={submit}>{busy ? 'Uploading…' : 'Upload & validate'}</button>
            </>
          ) : (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); importLink(); }}>
              <label htmlFor="roster-link">Google Sheets link (the sheet needs a Creators tab and an Invitations tab)</label>
              <input id="roster-link" data-testid="sheet-link-input" type="url" inputMode="url" autoComplete="off" placeholder="https://docs.google.com/spreadsheets/d/…" className="inp" value={link} onChange={(e) => setLink(e.target.value)} />
              <p className="text-muted text-sm">In Google Sheets, click Share → General access → "Anyone with the link" → Viewer. The whole spreadsheet is read and checked the same way as a file.</p>
              <button type="submit" data-testid="sheet-link-submit" className="btn btn-p self-start" disabled={!link.trim() || busy}>{busy ? 'Reading sheet…' : 'Import & validate'}</button>
            </form>
          )}
        </div>
      )}
      {v && !v.valid && (
        <>
          <div className="err" data-testid="validation-failed"><b>{v.problems.length} problem{v.problems.length === 1 ? '' : 's'} found.</b> Fix the file and upload again.
            {v.managersEmailed?.length > 0 && <> The list was emailed to {v.managersEmailed.join(', ')}.</>}</div>
          <div className="card" data-testid="validation-problem-list">
            {v.problems.map((p, i) => (
              <div key={i} data-testid={`validation-problem-${i}`} className="p-4 border-b border-[#EEF0EE] last:border-0">
                <div><b>{p.check}</b> · {p.sheet || 'File'}{p.row ? ` · row ${p.row}` : ''}</div>
                <div className="text-[#8A1C1C]">{p.message}</div>
                <div className="text-muted">Fix: {p.fix}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {v && (
        <>
          {v.valid && v.preview && (
            <>
              <div data-testid="validation-passed" className="card p-4 bg-[#DCEFE3] text-[#14532D]">All checks passed: {v.preview.invitations.length} invitations ready.</div>
              <div className="flex flex-wrap gap-5 items-start">
                <div className="card overflow-x-auto flex-[999_1_520px] min-w-0">
                  <table className="w-full min-w-[760px]" data-testid="review-table">
                    <thead><tr>{['Code', 'Creator', 'Product', 'Standard', 'Max', 'Deliverables', 'Manager'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                    <tbody>
                      {v.preview.invitations.map((i) => (
                        <tr key={i.code} data-testid={`review-row-${i.code}`}>
                          <td className="td font-semibold">{i.code}</td>
                          <td className="td">{i.creatorName}<div className="text-muted">{i.creatorEmail}</div></td>
                          <td className="td">{i.product}</td><td className="td">{inr(i.standardFee)}</td><td className="td">{inr(i.maxFee)}</td>
                          <td className="td">{i.deliverables}</td><td className="td">{i.managerEmail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="card p-4 flex-[1_1_320px]">
                  <h2 className="text-base">Sample email</h2>
                  <div className="text-muted">To: {v.preview.sampleEmail.to}</div>
                  <p className="font-semibold" data-testid="sample-email-subject">{v.preview.sampleEmail.subject}</p>
                  <pre data-testid="sample-email-body" className="bg-bg rounded-lg p-3 whitespace-pre-wrap font-sans">{v.preview.sampleEmail.body}</pre>
                </div>
              </div>
            </>
          )}
          <div className="flex gap-3">
            <button data-testid="upload-another" className="btn" onClick={reset}>{v.valid ? 'Start over' : 'Upload or link the corrected sheet'}</button>
            <button data-testid="launch-button" className="btn btn-p" disabled={!v.valid || busy} onClick={askLaunch}>{busy && !check ? 'Checking…' : 'Launch campaign'}</button>
          </div>
          <ConfirmDialog open={!!check} testId="launch-confirm" busy={busy} onCancel={() => setCheck(null)} onConfirm={launch}
            title={check ? `Email ${check.invitations} creator${check.invitations === 1 ? '' : 's'} now?` : ''}
            confirmLabel={check?.emailMode === 'gmail' ? `Send ${check.invitations} real emails` : `Launch test run`}>
            {check && (
              <>
                <p>{check.emailMode === 'gmail'
                  ? <>Real emails go out from <b>{check.sender}</b> straight away. This cannot be undone.</>
                  : <>Test run: no real email is sent. Invitations appear in the Mailbox, and you can simulate creator replies.</>}</p>
                {check.overlaps.length > 0 && (
                  <div className="err !bg-[#FFF7EE] !text-ink border border-[#E8B777]" data-testid="launch-overlaps">
                    <b>{check.overlaps.length} creator{check.overlaps.length === 1 ? ' is' : 's are'} already in another live campaign</b> and will get a second invitation:
                    <ul className="list-disc pl-5 mt-1">{check.overlaps.map((o) => <li key={o.code + o.otherCode}>{o.code} {o.creatorName}: {o.otherCode} in “{o.otherCampaign}” ({o.otherStatus})</li>)}</ul>
                  </div>
                )}
                {check.blocked.length > 0 && (
                  <div className="err" data-testid="launch-blocked">
                    <b>{check.blocked.length} creator{check.blocked.length === 1 ? ' has' : 's have'} opted out</b> since upload. No email will be sent to them:
                    <ul className="list-disc pl-5 mt-1">{check.blocked.map((o) => <li key={o.code}>{o.code} {o.creatorName}</li>)}</ul>
                  </div>
                )}
              </>
            )}
          </ConfirmDialog>
        </>
      )}
    </>
  );
}
