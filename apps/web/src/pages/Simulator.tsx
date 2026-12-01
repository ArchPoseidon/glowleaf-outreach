import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Campaign, CampaignDetail, Settings, useApi } from '../api';
import { SimPanel } from '../SimPanel';
import { Empty, ErrorBox, Loading } from '../ui';

export default function Simulator() {
  const [sp] = useSearchParams();
  const { data: settings } = useApi<Settings>('/api/settings');
  const { data: camps, error, reload } = useApi<Campaign[]>('/api/campaigns');
  const [cid, setCid] = useState(sp.get('campaignId') || '');
  const [inv, setInv] = useState('');
  useEffect(() => { if (!cid && camps?.length) setCid((camps.find((c) => c.status === 'LIVE') || camps[0]).id); }, [camps, cid]);
  const { data: detail, reload: reloadDetail } = useApi<CampaignDetail>(cid ? `/api/campaigns/${cid}` : null);
  const invites = detail?.invitations || [];
  useEffect(() => { if (invites.length && !invites.find((i) => i.id === inv)) setInv(invites[0].id); }, [invites, inv]);
  const cur = invites.find((i) => i.id === inv);
  return (
    <>
      <h1 className="text-2xl">Creator simulator</h1>
      {error && <ErrorBox msg={error} retry={reload} />}
      {!camps && !error && <Loading />}
      {camps && camps.length === 0 && <Empty>No campaigns yet. Upload one first.</Empty>}
      {settings?.emailMode === 'gmail' && <div className="err" data-testid="sim-disabled">The simulator is only available in Sandbox email mode.</div>}
      {camps && camps.length > 0 && settings?.emailMode !== 'gmail' && (
        <div className="flex flex-col gap-3 max-w-2xl">
          <label>Campaign<select data-testid="sim-campaign" className="inp" value={cid} onChange={(e) => setCid(e.target.value)}>{camps.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}</select></label>
          <label>Invite<select data-testid="sim-invite" className="inp" value={inv} onChange={(e) => setInv(e.target.value)}>{invites.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.creatorName} · {i.status}</option>)}</select></label>
          {cur ? <SimPanel inviteId={cur.id} campaignId={cid} defaultFrom={cur.creatorEmail} onDone={reloadDetail} /> : <Loading what="Loading invites…" />}
        </div>
      )}
    </>
  );
}
