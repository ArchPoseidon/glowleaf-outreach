import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Campaign, fmtClock, useApi } from '../api';
import { Empty, ErrorBox, Loading } from '../ui';

export default function Summary() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<{ ready: boolean; text: string | null; sentAt: string | null }>(`/api/campaigns/${id}/summary`);
  const { data: camp } = useApi<{ campaign: Campaign }>(`/api/campaigns/${id}`);
  const [copied, setCopied] = useState(false);
  const c = camp?.campaign;
  const when = !c ? 'It is sent once every invitation is resolved or the campaign window closes.'
    : !c.launchedAt ? 'The campaign has not been launched yet. The summary is sent after launch, once every invitation is resolved or the window closes.'
    : `It goes to the manager as soon as every invitation is resolved, and no later than ${fmtClock(c.hardDeadlineAt!)} when the campaign closes. ${c.counts.resolved} of ${c.counts.total} resolved so far.`;
  async function copy() {
    try { await navigator.clipboard.writeText(data?.text || ''); }
    catch { const t = document.createElement('textarea'); t.value = data?.text || ''; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  }
  return (
    <>
      <div><Link to={`/campaigns/${id}`} className="back-link">← Back to campaign</Link><h1 className="text-2xl mt-1">Summary</h1></div>
      {error && <ErrorBox msg={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && !data.ready && <Empty><p className="font-semibold text-ink">The summary is not ready yet.</p><p data-testid="summary-eta">{when}</p></Empty>}
      {data?.ready && (
        <>
          {data.sentAt && <div className="text-muted">Sent to manager {new Date(data.sentAt).toLocaleString('en-IN')}</div>}
          <pre data-testid="summary-text" className="card p-4 whitespace-pre-wrap font-mono text-[13px]">{data.text}</pre>
          <div className="flex flex-wrap gap-2">
            <button data-testid="summary-copy" className="btn btn-p" onClick={copy}>{copied ? 'Copied!' : 'Copy'}</button>
            <a data-testid="summary-export-csv" className="btn" href={`/api/campaigns/${id}/export?format=csv`} download>Export CSV</a>
            <a data-testid="summary-export-xlsx" className="btn" href={`/api/campaigns/${id}/export?format=xlsx`} download>Export Excel</a>
          </div>
        </>
      )}
    </>
  );
}
