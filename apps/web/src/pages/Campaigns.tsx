import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Campaign, fmtClock, fmtTime, useApi } from '../api';
import { Empty, ErrorBox, Loading, Pill } from '../ui';

type Filter = 'active' | 'LIVE' | 'READY' | 'COMPLETE' | 'VALIDATION_FAILED' | 'all';
const FILTERS: [Filter, string][] = [['active', 'Active & complete'], ['LIVE', 'Live'], ['READY', 'Ready'], ['COMPLETE', 'Complete'], ['VALIDATION_FAILED', 'Failed checks'], ['all', 'All']];

function countsText(c: Campaign) {
  const k = c.counts;
  const parts = [[k.confirmed, 'confirmed'], [k.negotiating, 'negotiating'], [k.awaiting, 'awaiting reply'], [k.escalated, 'escalated'], [k.declined, 'declined'], [k.noResponse, 'no response']]
    .filter(([n]) => (n as number) > 0).map(([n, l]) => `${n} ${l}`);
  return parts.length ? parts.join(' · ') : `${k.total} invitation${k.total === 1 ? '' : 's'}`;
}

export default function Campaigns() {
  const { data, error, loading, reload } = useApi<Campaign[]>('/api/campaigns');
  const [filter, setFilter] = useState<Filter>('active');
  const shown = (data || []).filter((c) => filter === 'all' ? true : filter === 'active' ? c.status !== 'VALIDATION_FAILED' : c.status === filter);
  const failed = (data || []).filter((c) => c.status === 'VALIDATION_FAILED').length;
  return (
    <>
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <h1 className="text-2xl">Campaigns</h1>
        <Link to="/upload" data-testid="campaigns-new-upload" className="btn btn-p">New upload</Link>
      </div>
      {error && <ErrorBox msg={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && (
        <Empty><p>No campaigns yet.</p><Link to="/upload" data-testid="empty-new-upload" className="text-brand underline inline-block py-1.5">Start with New upload</Link></Empty>
      )}
      {data && data.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter campaigns">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} data-testid={`campaign-filter-${f}`} className={`btn ${filter === f ? 'btn-p' : ''}`} onClick={() => setFilter(f)}>
              {label}{f === 'VALIDATION_FAILED' && failed ? ` (${failed})` : ''}
            </button>
          ))}
        </div>
      )}
      {data && data.length > 0 && shown.length === 0 && <Empty>No campaigns in this view.</Empty>}
      {shown.map((c) => (
        <article key={c.id} data-testid={`campaign-card-${c.id}`} className="card p-4 flex flex-wrap justify-between gap-3">
          <div className="min-w-0 flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg"><Link to={c.status === 'READY' || c.status === 'VALIDATION_FAILED' ? `/upload?campaignId=${c.id}` : `/campaigns/${c.id}`} className="hover:underline">{c.name}</Link></h2>
              <Pill status={c.status} />
              {c.mode === 'test' && <span data-testid={`test-badge-${c.id}`} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FCE7CF] text-[#8A4106]" title="No real email is sent for this campaign">TEST RUN</span>}
            </div>
            <div className="text-muted break-words">{c.fileName} · uploaded {fmtTime(c.uploadedAt)}{c.launchedAt ? ` · launched ${fmtTime(c.launchedAt)}` : ''}{c.status === 'LIVE' && c.hardDeadlineAt ? ` · closes ${fmtClock(c.hardDeadlineAt)}` : ''}</div>
            {c.status !== 'VALIDATION_FAILED' && <div>{c.counts.resolved}/{c.counts.total} resolved · {countsText(c)}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.status === 'VALIDATION_FAILED' && <Link className="btn" to={`/upload?campaignId=${c.id}`} data-testid={`campaign-problems-${c.id}`}>See problems</Link>}
            {c.status === 'VALIDATION_FAILED' && <Link className="btn btn-p" to="/upload">Upload corrected roster</Link>}
            {c.status === 'READY' && <Link className="btn btn-p" to={`/upload?campaignId=${c.id}`}>Review & launch</Link>}
            {(c.status === 'LIVE' || c.status === 'COMPLETE') && <Link className="btn" to={`/campaigns/${c.id}`}>Open</Link>}
            {c.status === 'LIVE' && c.counts.escalated > 0 && <Link className="btn" to="/escalations">{c.counts.escalated} escalated</Link>}
            {c.status === 'COMPLETE' && <Link className="btn" to={`/campaigns/${c.id}/summary`} data-testid={`campaign-summary-${c.id}`}>View summary</Link>}
            {c.status === 'COMPLETE' && <a className="btn" href={`/api/campaigns/${c.id}/export?format=xlsx`} download>Export Excel</a>}
          </div>
        </article>
      ))}
    </>
  );
}
