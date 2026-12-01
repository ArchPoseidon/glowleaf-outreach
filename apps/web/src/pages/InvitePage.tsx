import { Link, useParams } from 'react-router-dom';
import { fmtTime, inr, InviteDetail, Settings, useApi, fmtDate } from '../api';
import { SimPanel } from '../SimPanel';
import { ErrorBox, Loading, Pill } from '../ui';

const CLOSED = ['CONFIRMED', 'DECLINED', 'NO_RESPONSE', 'ESCALATED'];
const KIND: Record<string, string> = { invite: 'Invitation', reminder: 'Reminder', counter: 'Counter-offer', agreement: 'Fee agreement request', confirmation: 'Confirmation', polite_no: 'Polite no', clarify: 'Clarification request', clarify_close: 'Closing note', holding: 'Holding reply', thanks: 'Thank-you', escalation: 'Escalation to manager', summary: 'Summary', inbound: 'Creator reply', roster_error: 'Roster problems' };

export default function InvitePage() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<InviteDetail>(`/api/invitations/${id}`);
  const { data: settings } = useApi<Settings>('/api/settings');
  if (error && !data) return <ErrorBox msg={error} retry={reload} />;
  if (loading || !data) return <Loading />;
  const { invite: i, thread, ladder, ruleChecks, classifierRuns, escalation } = data;
  return (
    <>
      <div>
        <Link to={`/campaigns/${i.campaignId}`} className="back-link">← {i.campaignName}</Link>
        <h1 className="text-2xl mt-1 flex flex-wrap items-center gap-3">{i.code} · {i.creatorName} <span data-testid="invite-status"><Pill status={i.status} /></span></h1>
        <div className="text-muted">{i.creatorEmail} · {i.product} · {i.deliverables} · post by {fmtDate(i.postingDeadline)} · manager {i.managerEmail}</div>
      </div>
      {escalation && (
        <div data-testid="escalation-box" className="card p-4 !border-[#E8B777] bg-[#FFF7EE] flex flex-wrap justify-between gap-3 items-start">
          <div><b>Escalated:</b> <span className="capitalize">{escalation.term.replace(/_/g, ' ')}</span><div className="text-muted">{escalation.notes}</div>
            {escalation.handledAt && <div className="text-sm text-[#14532D] mt-1">Handled {fmtTime(escalation.handledAt)}{escalation.handledNote ? `: ${escalation.handledNote}` : ''}</div>}</div>
          <Link to="/escalations" className="btn">{escalation.handledAt ? 'View in escalations' : 'Decide in escalations inbox'}</Link>
        </div>
      )}
      <div className="flex flex-wrap gap-5 items-start">
        <section className="flex-[999_1_460px] min-w-0 flex flex-col gap-3">
          <h2 className="text-lg">Thread</h2>
          {thread.length === 0 && <p className="text-muted">No emails yet.</p>}
          {thread.map((m, idx) => (
            <article key={m.id} data-testid={`thread-message-${idx}`} className={`card p-3.5 ${m.direction === 'IN' ? 'bg-[#F4F6F3]' : ''}`}>
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted"><span><b className="text-ink">{m.from}</b> → {m.to}</span><span>{fmtTime(m.at)}</span></div>
              <div className="font-semibold mt-1.5">{m.subject}</div>
              <p className="whitespace-pre-wrap mt-1.5 text-[#3F4A44]">{m.body}</p>
              <div className="mt-2 text-xs text-muted flex flex-wrap gap-2">
                <span>{m.direction === 'OUT' ? 'Sent' : 'Received'} · {KIND[m.kind] ?? m.kind}{m.status !== 'SENT' && m.status !== 'RECEIVED' ? ` · ${m.status.toLowerCase()}` : ''}</span>
                {m.blockReason && <span className="px-1.5 rounded bg-[#FDECEC] text-[#8A1C1C]">Not sent: {m.blockReason}</span>}
                {m.flags.length > 0 && <span className="px-1.5 rounded bg-[#E5E7E6]" title="Technical flags">{m.flags.join(', ')}</span>}
              </div>
            </article>
          ))}
          <details className="card mt-3" data-testid="technical-audit">
          <summary className="p-3.5 cursor-pointer font-display font-semibold">Technical audit: how each reply was read ({classifierRuns.length})</summary>
          <div className="px-3.5 pb-3.5 flex flex-col gap-3">
          <p className="text-muted text-sm">The model only extracts facts from the reply. The rules decide what happens. Shown for auditing.</p>
          {classifierRuns.length === 0 && <p className="text-muted">No classifier runs.</p>}
          {classifierRuns.map((r, idx) => (
            <div key={r.id} data-testid={`classifier-run-${idx}`} className="card p-3.5 text-[13px]">
              <div className="text-muted mb-1">Run {idx + 1} · {r.adapter} · {fmtTime(r.at)}</div>
              <b>Raw input</b><pre className="bg-bg rounded p-2 whitespace-pre-wrap">{r.input?.rawBody}</pre>
              <b>Model output</b><pre className="bg-bg rounded p-2 whitespace-pre-wrap">{JSON.stringify(r.output, null, 2)}</pre>
              <b>Decision</b><pre className="bg-bg rounded p-2 whitespace-pre-wrap">{JSON.stringify(r.decision?.event)}{'\n'}{r.decision?.note}</pre>
              {r.error && <div className="err mt-1">{r.error}</div>}
            </div>
          ))}
          </div>
          </details>
        </section>
        <aside className="flex-[1_1_320px] flex flex-col gap-4">
          <div className="card p-4"><h2 className="text-base mb-2">Fee ladder</h2>
            <dl className="grid grid-cols-2 gap-y-1">
              <dt className="text-muted">Standard</dt><dd data-testid="ladder-standard">{inr(ladder.standard)}</dd>
              <dt className="text-muted">Asked</dt><dd data-testid="ladder-asked">{inr(ladder.asked)}</dd>
              <dt className="text-muted">Max</dt><dd data-testid="ladder-max">{inr(ladder.max)}</dd>
              <dt className="text-muted">Counters used</dt><dd data-testid="ladder-counters">{ladder.counterUsed} / {ladder.counterLimit}</dd>
              <dt className="text-muted">Current offer</dt><dd data-testid="ladder-offer">{inr(ladder.currentOffer)}</dd>
              <dt className="text-muted">Agreed</dt><dd data-testid="ladder-agreed">{inr(ladder.agreedFee)}</dd>
            </dl></div>
          <div className="card p-4"><h2 className="text-base mb-2">Rule checks</h2>
            {ruleChecks.length === 0 && <p className="text-muted">None yet.</p>}
            {ruleChecks.map((r, idx) => <p key={idx} data-testid={`rule-check-${idx}`} className={r.ok ? 'text-[#14532D]' : 'text-[#8A1C1C]'}>{r.ok ? '✓' : '✗'} {r.text}</p>)}</div>
          {settings?.emailMode === 'sandbox' && CLOSED.includes(i.status) && (
            <p data-testid="sim-closed-note" className="card p-3 text-sm bg-[#EEF0EE]">This invitation is closed ({i.status === 'ESCALATED' ? 'waiting on the manager' : 'final'}). A simulated reply will be stored and shown, but nothing is sent and the status does not change.</p>
          )}
          {settings?.emailMode === 'sandbox' && <SimPanel inviteId={i.id} campaignId={i.campaignId} defaultFrom={i.creatorEmail} onDone={reload} />}
        </aside>
      </div>
    </>
  );
}
