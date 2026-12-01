import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CampaignDetail, fmtClock, fmtTime, inr, InviteRow, Settings, useApi } from '../api';
import { bucket, ErrorBox, Loading, Pill, STATUS_LABEL } from '../ui';

const COLS: [string, string][] = [['awaiting', 'Awaiting'], ['negotiating', 'Negotiating'], ['escalated', 'Escalated'], ['confirmed', 'Confirmed'], ['closed', 'Closed']];

export default function CampaignPage() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<CampaignDetail>(`/api/campaigns/${id}`);
  const [view, setViewS] = useState<'table' | 'board'>(() => { try { return localStorage.getItem('glowleaf.view') === 'board' ? 'board' : 'table'; } catch { return 'table'; } });
  const [q, setQ] = useState('');
  const sandboxOn = data?.campaign?.mode === 'test';
  const setView = (v: 'table' | 'board') => { setViewS(v); try { localStorage.setItem('glowleaf.view', v); } catch { /* ignore */ } };
  if (error && !data) return <ErrorBox msg={error} retry={reload} />;
  if (loading || !data) return <Loading />;
  const { campaign: c, invitations, needsDecision, activity } = data;
  const k = c.counts;
  const rows = invitations.filter((i) => !q || (i.code + i.creatorName).toLowerCase().includes(q.toLowerCase()));
  const pct = c.windowMin ? Math.min(100, Math.round((c.elapsedMin / c.windowMin) * 100)) : 0;
  const closesText = !c.hardDeadlineAt ? 'Not launched yet' : c.status === 'COMPLETE' ? `Closed · summary ${c.summarySentAt ? 'sent ' + fmtClock(c.summarySentAt) : 'pending'}` : `${c.elapsedMin} of ${c.windowMin} min · closes at ${fmtClock(c.hardDeadlineAt)}`;
  const tiles: [string, string, number][] = [['confirmed', 'Confirmed', k.confirmed], ['negotiating', 'Negotiating', k.negotiating], ['awaiting', 'Awaiting', k.awaiting], ['escalated', 'Escalated', k.escalated], ['declined', 'Declined', k.declined], ['noresponse', 'No response', k.noResponse], ['total', 'Total', k.total]];
  return (
    <>
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div>
          <div className="text-muted">{STATUS_LABEL[c.status] ?? c.status} · {c.fileName}{c.launchedAt ? ` · launched ${fmtTime(c.launchedAt)}` : ''}</div>
          <h1 data-testid="campaign-name" className="text-[28px] flex flex-wrap items-center gap-3">{c.name}{c.mode === 'test' && <span data-testid="test-run-badge" className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#FCE7CF] text-[#8A4106]">TEST RUN · no real email</span>}</h1>
        </div>
        <div className="min-w-[280px]" data-testid="campaign-progress">
          <div className="flex justify-between gap-3 text-muted"><span data-testid="campaign-window">{closesText}</span><span><span data-testid="count-resolved">{k.resolved}</span> of {k.total} resolved</span></div>
          <div className="h-2 bg-line rounded-full mt-1.5" role="progressbar" aria-label="Campaign time used" aria-valuemin={0} aria-valuenow={c.elapsedMin} aria-valuemax={c.windowMin || 1} aria-valuetext={closesText}><div className="h-2 bg-brand rounded-full" style={{ width: `${pct}%` }} /></div>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {tiles.map(([key, label, n]) => (
          <div key={key} className="card px-4 py-3.5"><div className="text-muted text-xs font-medium">{label}</div><div data-testid={`count-${key}`} className="font-display text-[28px] font-semibold">{n}</div></div>
        ))}
      </div>
      {needsDecision.length > 0 && (
        <div data-testid="decision-panel" className="card p-4 !border-[#E8B777] bg-[#FFF7EE]">
          <div className="flex flex-wrap justify-between gap-2 items-center">
            <h2 className="text-lg">Needs your decision</h2>
            <Link to="/escalations" className="btn" data-testid="decision-open-inbox">Open escalations inbox</Link>
          </div>
          {needsDecision.map((e) => (
            <div key={e.inviteId} data-testid={`decision-item-${e.code}`} className="py-2 border-t border-[#F0D9BC] first:border-0 first:mt-0 mt-2">
              <Link to={`/invites/${e.inviteId}`} className="font-semibold text-brand py-1 inline-block">{e.code} · {e.creatorName}</Link>
              <div className="capitalize">{e.term.replace(/_/g, ' ')}</div><div className="text-muted">{e.notes} · {fmtTime(e.at)}</div>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-5 items-start">
        <section className="flex-[999_1_560px] min-w-0">
          <div className="flex flex-wrap justify-between gap-2 mb-3">
            <div className="flex border border-line rounded-lg overflow-hidden" role="group">
              <button data-testid="view-table" aria-pressed={view === 'table'} onClick={() => setView('table')} className={`px-3.5 min-h-[36px] ${view === 'table' ? 'bg-ink text-white' : 'bg-white'}`}>Table</button>
              <button data-testid="view-board" aria-pressed={view === 'board'} onClick={() => setView('board')} className={`px-3.5 min-h-[36px] ${view === 'board' ? 'bg-ink text-white' : 'bg-white'}`}>Board</button>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <input id="invite-search" data-testid="invite-search" className="inp !w-40" placeholder="Search invite, creator…" value={q} onChange={(e) => setQ(e.target.value)} />
              <label htmlFor="invite-search" className="sr-only">Search invitations</label>
              <Link data-testid="link-summary" to={`/campaigns/${id}/summary`} className="btn">View summary</Link>
              <a data-testid="export-csv" href={`/api/campaigns/${id}/export?format=csv`} className="btn" download>Export CSV</a>
              <a data-testid="export-xlsx" href={`/api/campaigns/${id}/export?format=xlsx`} className="btn" download>Export Excel</a>
              {sandboxOn && <Link data-testid="link-simulator" to={`/simulator?campaignId=${id}`} className="btn">Open creator simulator</Link>}
            </div>
          </div>
          {view === 'table' ? <TableView rows={rows} /> : <BoardView rows={rows} />}
        </section>
        <aside data-testid="activity-feed" className="card p-4 flex-[1_1_280px] max-h-[640px] overflow-y-auto">
          <h2 className="text-lg mb-2">Activity</h2>
          {activity.length === 0 && <p className="text-muted">No activity yet.</p>}
          {activity.map((a) => (
            <p key={a.id} className="text-muted py-1 border-t border-[#EEF0EE] first:border-0"><span className="text-xs">{fmtTime(a.at)}</span><br />{a.inviteId ? <Link className="text-brand" to={`/invites/${a.inviteId}`}>{a.text}</Link> : a.text}</p>
          ))}
        </aside>
      </div>
    </>
  );
}

function TableView({ rows }: { rows: InviteRow[] }) {
  return (
    <>
    <ul className="md:hidden flex flex-col gap-2" data-testid="invite-cards">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={`/invites/${r.id}`} className="card p-3 flex flex-col gap-1">
            <div className="flex justify-between gap-2 items-center"><b className="text-brand">{r.code}</b><Pill status={r.status} /></div>
            <div>{r.creatorName} <span className="text-muted">· {r.niche}</span></div>
            <div className="text-sm">Offer {inr(r.agreedFee ?? r.currentOffer)} <span className="text-muted">(std {inr(r.standardFee)} · max {inr(r.maxFee)})</span></div>
            <div className="text-sm text-muted">Next: {r.nextStep}</div>
          </Link>
        </li>
      ))}
      {rows.length === 0 && <li className="card p-3 text-muted">No invitations match.</li>}
    </ul>
    <div className="card overflow-x-auto hidden md:block">
      <table className="w-full min-w-[820px]">
        <thead><tr>{['Invite', 'Creator', 'Std / Max', 'Current offer', 'Status', 'Last event', 'Next step'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`invite-row-${r.code}`}>
              <td className="td font-semibold"><Link className="text-brand" to={`/invites/${r.id}`}>{r.code}</Link></td>
              <td className="td">{r.creatorName}<div className="text-muted">{r.niche}</div></td>
              <td className="td">{inr(r.standardFee)} / {inr(r.maxFee)}</td>
              <td className="td" data-testid={`offer-${r.code}`}>{inr(r.agreedFee ?? r.currentOffer)}</td>
              <td className="td"><Pill status={r.status} testId={`status-pill-${r.code}`} /></td>
              <td className="td">{r.lastEvent}</td><td className="td">{r.nextStep}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td className="td text-muted" colSpan={7}>No invitations match.</td></tr>}
        </tbody>
      </table>
    </div>
    </>
  );
}

function BoardView({ rows }: { rows: InviteRow[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {COLS.map(([key, label]) => {
        const items = rows.filter((r) => bucket(r.status) === key);
        return (
          <div key={key} data-testid={`board-column-${key}`} className="bg-[#EEF1EE] rounded-xl p-2.5 min-w-[190px] flex-1">
            <div className="font-semibold">{label} <span className="text-muted">{items.length}</span></div>
            {items.map((r) => (
              <Link key={r.id} to={`/invites/${r.id}`} data-testid={`invite-row-${r.code}`} className="card p-2.5 mt-2 block">
                <div className="flex justify-between gap-1"><b>{r.code}</b><Pill status={r.status} testId={`status-pill-${r.code}`} /></div>
                <div>{r.creatorName}</div>
                <div className="text-muted" data-testid={`offer-${r.code}`}>{inr(r.agreedFee ?? r.currentOffer)}</div>
              </Link>
            ))}
          </div>
        );
      })}
    </div>
  );
}
