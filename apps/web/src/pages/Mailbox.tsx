import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmailOut, fmtTime, useApi } from '../api';

type Mail = EmailOut & { inviteId?: string | null };
import { Empty, ErrorBox, Loading } from '../ui';

const FOLDERS = ['all', 'sent', 'received', 'escalations', 'unmatched'];

export default function Mailbox() {
  const [folder, setFolder] = useState('all');
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, loading, reload } = useApi<Mail[]>(`/api/mailbox?folder=${folder}`);
  return (
    <>
      <h1 className="text-2xl">Mailbox</h1>
      <div className="flex flex-wrap gap-2">
        {FOLDERS.map((f) => <button key={f} data-testid={`mailbox-folder-${f}`} aria-pressed={folder === f} className={`btn capitalize ${folder === f ? 'btn-p' : ''}`} onClick={() => { setFolder(f); setOpen(null); }}>{f}</button>)}
      </div>
      {error && <ErrorBox msg={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && <Empty>No emails in this folder.</Empty>}
      {data && data.length > 0 && (
        <>
          <ul className="md:hidden flex flex-col gap-2" data-testid="mailbox-cards">
            {data.map((m, idx) => (
              <li key={m.id} className="card">
                <details open={open === idx} onToggle={(e) => { const o = (e.target as HTMLDetailsElement).open; if (o) setOpen(idx); else if (open === idx) setOpen(null); }}>
                  <summary className="p-3 cursor-pointer flex flex-col gap-0.5 list-none">
                    <span className="flex justify-between gap-2 text-sm text-muted"><span>{m.direction === 'OUT' ? 'Sent' : 'Received'} · {fmtTime(m.at)}</span><span>{m.status}</span></span>
                    <span className="font-semibold break-words">{m.subject}</span>
                    <span className="text-sm text-muted break-all">{m.direction === 'OUT' ? `To ${m.to}` : `From ${m.from}`}</span>
                  </summary>
                  <div className="px-3 pb-3 flex flex-col gap-2">
                    {m.inviteId && m.inviteCode ? <Link className="text-brand underline self-start py-1" to={`/invites/${m.inviteId}`}>Open {m.inviteCode} thread</Link> : <span className="text-muted">Unmatched</span>}
                    <pre className="whitespace-pre-wrap font-sans bg-bg rounded-lg p-2">{m.body}</pre>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <div className="card overflow-x-auto hidden md:block">
            <table className="w-full min-w-[760px]">
              <thead><tr>{['When', 'Dir', 'From → To', 'Subject', 'Invite', 'Status'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {data.map((m, idx) => (
                  <Fragment key={m.id}>
                    <tr data-testid={`mailbox-row-${idx}`} className="cursor-pointer hover:bg-bg" onClick={() => setOpen(open === idx ? null : idx)}>
                      <td className="td whitespace-nowrap">{fmtTime(m.at)}</td><td className="td">{m.direction}</td>
                      <td className="td">{m.from} → {m.to}</td>
                      <td className="td"><button type="button" className="text-left underline-offset-2 hover:underline" aria-expanded={open === idx} onClick={(e) => { e.stopPropagation(); setOpen(open === idx ? null : idx); }}>{m.subject}</button></td>
                      <td className="td">{m.inviteId && m.inviteCode ? <Link className="text-brand" to={`/invites/${m.inviteId}`} onClick={(e) => e.stopPropagation()}>{m.inviteCode}</Link> : <span className="text-muted">unmatched</span>}</td>
                      <td className="td">{m.status}{m.blockReason ? ` (${m.blockReason})` : ''}</td>
                    </tr>
                    {open === idx && <tr><td colSpan={6} className="td bg-bg"><pre className="whitespace-pre-wrap font-sans">{m.body}</pre></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
