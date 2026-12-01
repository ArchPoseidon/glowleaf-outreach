import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EscalationItem, EscalationList, fmtTime, inr, post, useApi } from '../api';
import { Empty, ErrorBox, Loading, Pill } from '../ui';

const FILTERS: ['open' | 'handled' | 'all', string][] = [['open', 'Open'], ['handled', 'Handled'], ['all', 'All']];

export default function Escalations() {
  const [filter, setFilter] = useState<'open' | 'handled' | 'all'>('open');
  const { data, error, loading, reload } = useApi<EscalationList>(`/api/escalations?status=${filter}`);
  return (
    <>
      <div>
        <h1 className="text-2xl">Escalations</h1>
        <p className="text-muted max-w-2xl">Creators who raised terms outside the brief. The app has stopped negotiating with them and sent one holding reply. Decide with the creator yourself, then mark the item handled. Marking handled only records your outcome: it does not change the status, the fee or send any email.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter escalations">
        {FILTERS.map(([f, label]) => (
          <button key={f} type="button" data-testid={`esc-filter-${f}`} aria-pressed={filter === f} className={`btn ${filter === f ? 'btn-p' : ''}`} onClick={() => setFilter(f)}>
            {label}{f === 'open' && data ? ` (${data.open})` : ''}
          </button>
        ))}
      </div>
      {error && <ErrorBox msg={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && data.items.length === 0 && <Empty>{filter === 'open' ? 'Nothing waiting for you. New escalations appear here as soon as a creator raises an out-of-brief term.' : 'No escalations here.'}</Empty>}
      {data && data.items.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="esc-list">
          {data.items.map((e) => <EscCard key={e.inviteId} e={e} onChange={reload} />)}
        </div>
      )}
    </>
  );
}

function EscCard({ e, onChange }: { e: EscalationItem; onChange: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const handled = !!e.handledAt;
  const subject = e.threadSubject.startsWith('Re:') ? e.threadSubject : `Re: ${e.threadSubject}`;
  const mailto = `mailto:${encodeURIComponent(e.creatorEmail)}?subject=${encodeURIComponent(subject)}`;
  async function mark(h: boolean) {
    setBusy(true); setErr(null);
    try { await post(`/api/escalations/${e.inviteId}/handled`, { handled: h, note }); setNote(''); onChange(); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(e.creatorEmail); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  }
  return (
    <article data-testid={`esc-item-${e.code}`} className={`card p-4 flex flex-col gap-2 ${handled ? '' : '!border-[#E8B777] bg-[#FFF7EE]'}`}>
      <div className="flex flex-wrap justify-between gap-2 items-start">
        <div>
          <Link to={`/invites/${e.inviteId}`} className="font-semibold text-brand py-1 inline-block">{e.code} · {e.creatorName}</Link>
          <div className="text-muted text-sm">{e.campaignName} · <Link to={`/campaigns/${e.campaignId}`} className="text-brand underline">open campaign</Link> · raised {fmtTime(e.at)}</div>
        </div>
        <div className="flex gap-2 items-center"><Pill status={e.inviteStatus} />{handled && <span className="text-sm font-semibold text-[#14532D]">Handled</span>}</div>
      </div>
      <div><b className="capitalize">{e.term.replace(/_/g, ' ')}</b>{e.notes ? `: ${e.notes}` : ''}</div>
      <div className="text-muted text-sm">Offer on the table {inr(e.offerOnTable)} · approved maximum {inr(e.maxFee)} · manager {e.managerEmail}</div>
      {handled ? (
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-sm">Handled {fmtTime(e.handledAt!)}{e.handledNote ? `: ${e.handledNote}` : ''}</span>
          <button type="button" className="btn" disabled={busy} onClick={() => mark(false)} data-testid={`esc-reopen-${e.code}`}>Reopen</button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <a className="btn" href={mailto} data-testid={`esc-email-${e.code}`}>Email creator</a>
            <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy email address'}</button>
          </div>
          <label className="text-sm" htmlFor={`note-${e.inviteId}`}>What did you decide? (optional, kept in the audit log)</label>
          <div className="flex flex-wrap gap-2">
            <input id={`note-${e.inviteId}`} data-testid={`esc-note-${e.code}`} className="inp flex-1 min-w-[200px]" value={note} maxLength={1000} placeholder="e.g. Agreed 3-month exclusivity at ₹15,000 by phone" onChange={(x) => setNote(x.target.value)} />
            <button type="button" className="btn btn-p" disabled={busy} onClick={() => mark(true)} data-testid={`esc-handle-${e.code}`}>{busy ? 'Saving…' : 'Mark handled'}</button>
          </div>
        </div>
      )}
      {err && <div className="err" role="alert">{err}</div>}
    </article>
  );
}
