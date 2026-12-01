import { fmtTime, useApi } from '../api';
import { ErrorBox, Loading } from '../ui';

export default function Rules() {
  const r = useApi<{ rules: { id: string; text: string }[]; dnc: { email: string; reason: string; at: string }[] }>('/api/rules');
  const a = useApi<{ id: string; at: string; actor: string; type: string; campaignId: string | null; inviteCode: string | null; data: unknown }[]>('/api/audit?limit=200');
  return (
    <>
      <h1 className="text-2xl">Rules &amp; audit log</h1>
      {(r.error || a.error) && <ErrorBox msg={(r.error || a.error)!} retry={() => { r.reload(); a.reload(); }} />}
      <div className="flex flex-wrap gap-5 items-start">
        <div className="flex-[1_1_320px] flex flex-col gap-4">
          <div className="card p-4" data-testid="rules-list"><h2 className="text-base mb-2">Rules</h2>
            {!r.data && !r.error && <Loading />}
            {r.data?.rules.map((x) => <p key={x.id} data-testid={`rule-${x.id}`} className="py-1"><b>{x.id}</b> {x.text}</p>)}</div>
          <div className="card p-4" data-testid="dnc-list"><h2 className="text-base mb-2">Do-not-contact list</h2>
            {r.data && r.data.dnc.length === 0 && <p className="text-muted">Nobody has opted out.</p>}
            {r.data?.dnc.map((d) => <p key={d.email} className="py-1">{d.email} <span className="text-muted">· {d.reason} · {fmtTime(d.at)}</span></p>)}</div>
        </div>
        <div className="card p-4 flex-[2_1_420px] min-w-0" data-testid="audit-log"><h2 className="text-base mb-2">Audit log</h2>
          {!a.data && !a.error && <Loading />}
          {a.data && a.data.length === 0 && <p className="text-muted">No events yet.</p>}
          {a.data?.map((e, idx) => (
            <div key={e.id} data-testid={`audit-row-${idx}`} className="py-1.5 border-t border-[#EEF0EE] first:border-0">
              <span className="text-xs text-muted">{fmtTime(e.at)} · {e.actor}</span><br />
              <b>{e.type}</b>{e.inviteCode ? ` · ${e.inviteCode}` : ''} <span className="text-muted break-all text-xs">{JSON.stringify(e.data)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
