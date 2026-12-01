import { NavLink, Route, Routes, Navigate, Link } from 'react-router-dom';
import { EscalationList, Settings, useApi, useTicker } from './api';

function DemoBanner() {
  const { data } = useApi<{ owner: boolean; publicDemo: boolean }>('/api/whoami');
  if (!data?.publicDemo) return null;
  return <div data-testid="demo-banner" role="status" className="card p-3 bg-[#FFF7EE] !border-[#E8B777]">Read-only public view. This app sends real email, so uploading, launching and settings are for the owner only, and email addresses are masked.</div>;
}
import Campaigns from './pages/Campaigns';
import Upload from './pages/Upload';
import CampaignPage from './pages/CampaignPage';
import Summary from './pages/Summary';
import InvitePage from './pages/InvitePage';
import Mailbox from './pages/Mailbox';
import Simulator from './pages/Simulator';
import Rules from './pages/Rules';
import SettingsPage from './pages/SettingsPage';
import Escalations from './pages/Escalations';

const nav: [string, string, string][] = [
  ['/campaigns', 'Campaigns', 'nav-campaigns'], ['/escalations', 'Escalations', 'nav-escalations'], ['/upload', 'New upload', 'nav-upload'], ['/mailbox', 'Mailbox', 'nav-mailbox'],
  ['/simulator', 'Creator simulator', 'nav-simulator'], ['/rules', 'Rules & audit log', 'nav-rules'], ['/settings', 'Settings', 'nav-settings'],
];

function Sidebar() {
  const { data: settings } = useApi<Settings>('/api/settings');
  const { data: escList } = useApi<EscalationList>('/api/escalations?status=open');
  const esc = escList?.open ?? 0; // open escalations across every campaign, live or closed
  const sandbox = settings?.emailMode === 'sandbox';
  return (
    <nav className="bg-ink text-[#E8EEEA] md:w-60 md:min-h-screen md:flex-none p-4 flex md:flex-col flex-wrap gap-1.5">
      <Link to="/campaigns" className="font-display font-semibold text-[17px] text-white px-2 pb-2 md:pb-3 w-full md:w-auto">🌿 Glowleaf Outreach</Link>
      {nav.filter(([to]) => to !== '/simulator' || sandbox).map(([to, label, id]) => (
        <NavLink key={to} to={to} data-testid={id}
          className={({ isActive }) => `px-2.5 py-2 rounded-lg flex justify-between hover:bg-[#25352D] ${isActive ? 'bg-[#25352D] text-mint' : ''}`}>
          {label}
          {to === '/escalations' && esc > 0 && <span className="ml-2 px-2 rounded-full text-xs font-semibold bg-[#FCE7CF] text-[#8A4106]" aria-label={`${esc} open`}>{esc}</span>}
        </NavLink>
      ))}
      <div className="md:mt-auto flex md:flex-col flex-wrap gap-1.5 p-2">
        <span data-testid="badge-email-mode" className={`px-2.5 py-1 rounded-full text-xs font-semibold ${sandbox ? 'bg-[#FCE7CF] text-[#8A4106]' : 'bg-[#DCEFE3] text-[#14532D]'}`}>
          {settings ? (sandbox ? 'TEST SANDBOX' : 'LIVE EMAIL · GMAIL') : '…'}
        </span>
        <span data-testid="badge-clock-mode" className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#EEF0EE] text-[#3F4A44]">
          {settings ? (settings.clockMode === 'demo' ? `Demo clock · reminder ${settings.timing.reminderMin}m · give up ${settings.timing.noResponseMin}m` : 'Real clock') : '…'}
        </span>
        <Link to="/escalations" data-testid="badge-escalations" className={`px-2.5 py-1 rounded-full text-xs font-semibold ${esc ? 'bg-[#FCE7CF] text-[#8A4106]' : 'bg-[#25352D] text-[#A9B6AE]'}`}>
          {esc} escalated{esc ? ' · review' : ''}
        </Link>
      </div>
    </nav>
  );
}

export default function App() {
  useTicker();
  const { data: appSettings } = useApi<Settings>('/api/settings');
  const sandboxOn = appSettings?.emailMode === 'sandbox';
  return (
    <div className="md:flex min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 p-4 md:p-8 flex flex-col gap-5">
        <DemoBanner />
        <Routes>
          <Route path="/" element={<Navigate to="/campaigns" replace />} />
          <Route path="/campaigns" element={<Campaigns />} />
          <Route path="/escalations" element={<Escalations />} />
          <Route path="/upload" element={<Upload />} />
          <Route path="/campaigns/:id" element={<CampaignPage />} />
          <Route path="/campaigns/:id/summary" element={<Summary />} />
          <Route path="/invites/:id" element={<InvitePage />} />
          <Route path="/mailbox" element={<Mailbox />} />
          {sandboxOn && <Route path="/simulator" element={<Simulator />} />}
          <Route path="/rules" element={<Rules />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/campaigns" replace />} />
        </Routes>
      </main>
    </div>
  );
}
